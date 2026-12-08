
'use client';
import React from 'react';
import { useForm, useWatch, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { Client, Companion } from '@/lib/types';
import { PlaceHolderImages } from '@/lib/placeholder-images';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CalendarIcon, Check, ChevronsUpDown, Bell, Trash2, Loader2, PlusCircle } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { format, parse } from 'date-fns';
import { useCountries, type CountryInfo } from '@/hooks/use-countries';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../ui/command';
import parsePhoneNumber, { AsYouType, isValidPhoneNumber, type CountryCode } from 'libphonenumber-js';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { serverTimestamp } from 'firebase/firestore';
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { useFormPersistence } from '@/hooks/use-form-persistence';
import { DialogFooter } from '../ui/dialog';
import { Separator } from '../ui/separator';
import { Label } from '../ui/label';


// Firestore rejects `undefined` anywhere (incl. nested objects / array items).
// Recursively replace undefined with null. Safe here because dates are already
// serialized and serverTimestamp() sentinels are added separately, not cleaned.
function deepStripUndefined(value: any): any {
  if (Array.isArray(value)) return value.map(deepStripUndefined);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, any> = {};
    for (const key of Object.keys(value)) {
      const cleaned = deepStripUndefined(value[key]);
      out[key] = cleaned === undefined ? null : cleaned;
    }
    return out;
  }
  return value === undefined ? null : value;
}

const SERVICE_OPTIONS = [
  { value: 'flight', label: 'Flight' },
  { value: 'hotel', label: 'Hotel' },
  { value: 'visa', label: 'Visa' },
  { value: 'transfers', label: 'Transfers' },
  { value: 'activity', label: 'Activity' },
  { value: 'localTours', label: 'Local Tours' },
] as const;

// Form values are persisted to localStorage (useFormPersistence), where Dates
// are serialized to strings. Revive strings back into Date objects so z.date()
// validation doesn't fail with "Expected date, received string".
const optionalDate = z.preprocess((v) => {
  if (v === '' || v === null || v === undefined) return undefined;
  if (typeof v === 'string') {
    const d = new Date(v);
    return isNaN(d.getTime()) ? undefined : d;
  }
  return v;
}, z.date().optional());

const formSchema = z.object({
  name: z.string().min(2, { message: 'Name is required.' }),
  email: z.string().email({ message: 'Invalid email address.' }).optional().or(z.literal('')),
  country: z.string().optional(),
  phone: z.string().min(1, { message: 'Phone is required.' }),
  altPhone: z.string().optional().or(z.literal('')),
  travelPurpose: z.string().optional(),
  dateOfBirth: optionalDate,
  gender: z.enum(['male', 'female', 'other']).optional(),
  nationality: z.string().optional(),
  preferredDestination: z.string().optional(),
  preferredTravelDates: z.object({
    from: optionalDate,
    to: optionalDate,
  }).optional(),
  tripDestinations: z.array(z.object({
    destination: z.string().optional(),
    from: optionalDate,
    to: optionalDate,
  })).optional(),
  services: z.array(z.enum(['flight', 'hotel', 'visa', 'transfers', 'activity', 'localTours'])).optional(),
  additionalServices: z.array(z.string()).optional(),
  preferences: z.string().optional(),
  status: z.enum(['active', 'inactive', 'lead', 'prospect']),
  visaStatus: z.enum(['toStart', 'inProcess', 'applied', 'approved', 'rejected', 'completed', '']).optional(),
  pax: z.coerce.number().int().min(1, "PAX must be at least 1.").optional(),
  companions: z.array(z.object({
    name: z.string().min(1, 'Companion name is required.'),
    type: z.enum(['adult', 'child', 'infant']).optional(),
  })).optional(),
  assignedEmployees: z.array(z.string()).optional(),
  organizationId: z.string().optional(),
  doNotEmail: z.boolean().optional(),
}).refine(data => !data.phone || !data.country || isValidPhoneNumber(data.phone, data.country as CountryCode), {
  message: "Invalid phone number for the selected country.",
  path: ["phone"],
});

type ClientFormValues = z.infer<typeof formSchema>;

interface ClientFormProps {
  onSubmit: (data: Partial<Client>) => void;
  onCancel: () => void;
  client?: Client;
  isPublicForm?: boolean;
  isSubmitting?: boolean;
  canAssign?: boolean;
  staffUsers?: { id: string; name: string }[];
  organizations?: { id: string; name: string }[];
  /** Pre-selects the organization for a NEW client (e.g. created from an org page). */
  defaultOrganizationId?: string;
}

// Radix <SelectItem> rejects an empty-string value, so we use this sentinel to
// represent "no organization" and convert it back to null on submit.
const NO_ORG = '__none__';

const Combobox = ({
  field,
  data,
  placeholder,
  isPublicForm,
}: {
  field: any;
  data: readonly (string | CountryInfo)[];
  placeholder: string;
  isPublicForm?: boolean;
}) => {
  const [open, setOpen] = React.useState(false);

  const isCountryInfo = (d: any): d is CountryInfo =>
    typeof d === 'object' && 'value' in d && 'label' in d;

  const findLabel = (value: string) => {
    const item = data.find(
      (item) => (isCountryInfo(item) ? item.value : item) === value
    );
    return item
      ? isCountryInfo(item)
        ? item.label
        : item
      : placeholder;
  };

  const comboboxTriggerClass = isPublicForm 
    ? "bg-white/20 border-white/30 text-white hover:bg-white/30" 
    : "";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FormControl>
          <Button
            variant="outline"
            role="combobox"
            className={cn(
              'w-full justify-between',
              !field.value && (isPublicForm ? 'text-white/60' : 'text-muted-foreground'),
              comboboxTriggerClass
            )}
          >
            {findLabel(field.value)}
            <ChevronsUpDown className={cn(
              "ml-2 h-4 w-4 shrink-0",
              isPublicForm ? "opacity-70" : "opacity-50"
            )} />
          </Button>
        </FormControl>
      </PopoverTrigger>

      <PopoverContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={cn(
          "w-[--radix-popover-trigger-width] p-0",
          isPublicForm ? "bg-gray-800 text-white border-white/20" : ""
        )}
        side="bottom"
        align="start"
        avoidCollisions={false}
      >
        <Command>
          <CommandInput
            placeholder={`Search ${placeholder.toLowerCase()}...`}
            className="h-9"
          />

          <CommandList className="max-h-60 overflow-y-auto overscroll-contain">
            <CommandEmpty>
              No {placeholder.toLowerCase()} found.
            </CommandEmpty>

            <CommandGroup>
              {data.map((item) => {
                const label = isCountryInfo(item) ? item.label : item;
                const value = isCountryInfo(item) ? item.value : item;

                return (
                  <CommandItem
                    key={value}
                    value={label}
                    onSelect={() => {
                      field.onChange(value);
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn(
                        'mr-2 h-4 w-4',
                        value === field.value
                          ? 'opacity-100'
                          : 'opacity-0'
                      )}
                    />
                    {label}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};

export const ClientForm = React.forwardRef<HTMLFormElement, ClientFormProps>(({ onSubmit, onCancel, client, isPublicForm = false, isSubmitting = false, canAssign = false, staffUsers = [], organizations = [], defaultOrganizationId }, ref) => {
  const { countryNames, countryOptions, nationalities } = useCountries();
  const { user } = useUser();
  const { toast } = useToast();
  // Only persist form state for new clients — edits always load from the saved
  // server data, so persisting draft state would just overwrite the real values.
  const FORM_KEY = client ? null : 'new-client-form';

  // Radix UI's Dialog FocusScope intercepts Tab at the document level and
  // rebuilds its own tabbable list — it misses elements across section
  // boundaries and loops back to the top. We take over Tab entirely:
  // preventDefault + stopPropagation so neither Radix nor the browser acts,
  // then manually move focus through the form's real tabbable elements in
  // DOM order. Shift+Tab works in reverse; at the last field, Tab stops
  // (no loop) so the user can dismiss the dialog naturally with Escape.
  const formInnerRef = React.useRef<HTMLFormElement | null>(null);
  React.useEffect(() => {
    const el = formInnerRef.current;
    if (!el) return;

    function getTabbable(container: HTMLElement): HTMLElement[] {
      return Array.from(
        container.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
        )
      ).filter((node) => {
        if (node.tabIndex < 0) return false;
        if (node.closest('[aria-hidden="true"]')) return false;
        // skip elements that are not rendered (display:none / visibility:hidden)
        const style = window.getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        return true;
      });
    }

    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      e.preventDefault();
      e.stopPropagation();

      const tabbable = getTabbable(el);
      const idx = tabbable.indexOf(document.activeElement as HTMLElement);

      if (e.shiftKey) {
        const prev = idx > 0 ? tabbable[idx - 1] : tabbable[tabbable.length - 1];
        prev?.focus();
      } else {
        if (idx < tabbable.length - 1) tabbable[idx + 1]?.focus();
        // at last element: do nothing — user can Escape to close dialog
      }
    };

    el.addEventListener('keydown', handler, { capture: true });
    return () => el.removeEventListener('keydown', handler, { capture: true });
  }, []);

  // When submit is blocked by validation, react-hook-form silently does nothing —
  // surface the first problem so the user (esp. on the public intake) knows why.
  function handleInvalid(errors: Record<string, any>) {
    const firstKey = Object.keys(errors)[0];
    const firstMsg =
      (errors[firstKey]?.message as string) ||
      (errors[firstKey]?.root?.message as string) ||
      'Please fill in all required fields correctly.';
    toast({
      variant: 'destructive',
      title: 'Please check the form',
      description: String(firstMsg),
    });
  }
  
  const form = useForm<ClientFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: client?.name || '',
      email: client?.email || '',
      country: client?.phone ? (parsePhoneNumber(client.phone)?.country ?? 'IN') : 'IN',
      phone: client?.phone ? (parsePhoneNumber(client.phone)?.nationalNumber ?? client.phone) : '',
      altPhone: client?.altPhone || '',
      travelPurpose: client?.travelPurpose || '',
      dateOfBirth: client?.dateOfBirth ? new Date(client.dateOfBirth) : undefined,
      gender: client?.gender,
      nationality: client?.nationality || 'Indian',
      preferredDestination: client?.preferredDestination || '',
      preferredTravelDates: {
        from: client?.preferredTravelDates?.from ? new Date(client.preferredTravelDates.from) : undefined,
        to: client?.preferredTravelDates?.to ? new Date(client.preferredTravelDates.to) : undefined,
      },
      tripDestinations: client?.tripDestinations?.map(d => ({
        destination: d.destination || '',
        from: d.from ? new Date(d.from) : undefined,
        to: d.to ? new Date(d.to) : undefined,
      })) || [],
      services: Array.isArray(client?.services) ? client.services : (client?.services ? [client.services as any] : []),
      additionalServices: client?.additionalServices || [],
      preferences: client?.preferences || '',
      status: client?.status || 'prospect',
      visaStatus: client?.visaStatus || '',
      pax: client?.pax || 1,
      companions: client?.companions || [],
      assignedEmployees: client?.assignedEmployees || [],
      organizationId: client?.organizationId || defaultOrganizationId || '',
      doNotEmail: client?.doNotEmail || false,
    },
  });
  
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "companions",
  });

  const { fields: tripFields, append: appendTrip, remove: removeTrip } = useFieldArray({
    control: form.control,
    name: "tripDestinations",
  });

  const { clearSavedData } = useFormPersistence<ClientFormValues>(FORM_KEY, form);

  function handleSubmit(values: ClientFormValues) {
    if ((!user && !isPublicForm) || isSubmitting) {
        return;
    }
    const randomAvatar = PlaceHolderImages[Math.floor(Math.random() * PlaceHolderImages.length)].imageUrl;
    const phoneNumber = values.phone && values.country ? parsePhoneNumber(values.phone, values.country as CountryCode) : null;

    const { country, ...restOfValues } = values;
    
    const dataToSubmit: { [key: string]: any } = {
      ...restOfValues,
    };

    // Replace all top-level undefined values with null
    Object.keys(dataToSubmit).forEach(keyStr => {
      const key = keyStr as keyof typeof dataToSubmit;
      if (dataToSubmit[key] === undefined) {
        dataToSubmit[key] = null;
      }
    });

    // Now, perform specific transformations
    dataToSubmit.phone = phoneNumber?.format('E.164') || values.phone;
    dataToSubmit.altPhone = values.altPhone || undefined;
    dataToSubmit.avatar = client?.avatar || randomAvatar;
    dataToSubmit.companions = (values.companions || []).map(c => ({
        name: c.name,
        type: c.type || 'adult',
    }));
    
    dataToSubmit.dateOfBirth = values.dateOfBirth ? values.dateOfBirth.toISOString() : null;

    dataToSubmit.preferredTravelDates = {
        from: values.preferredTravelDates?.from?.toISOString() ?? null,
        to: values.preferredTravelDates?.to?.toISOString() ?? null,
    };

    dataToSubmit.assignedEmployees = values.assignedEmployees && values.assignedEmployees.length > 0
        ? values.assignedEmployees
        : null;

    dataToSubmit.organizationId = values.organizationId && values.organizationId !== NO_ORG
        ? values.organizationId
        : null;

    dataToSubmit.tripDestinations = (values.tripDestinations || []).map(d => ({
        destination: d.destination || null,
        from: d.from ? d.from.toISOString() : null,
        to: d.to ? d.to.toISOString() : null,
    }));

    if (!dataToSubmit.additionalServices) {
      dataToSubmit.additionalServices = [];
    }

    const auditFields = client
        ? { updatedBy: user?.uid || 'public_form' }
        : {
            createdAt: serverTimestamp(),
            createdBy: user?.uid || 'public_form',
            updatedBy: user?.uid || 'public_form',
          };

    onSubmit({
      ...deepStripUndefined(dataToSubmit),
      ...auditFields
    } as Partial<Client>);

    if (!isPublicForm) {
      clearSavedData();
    }
  }
  
  const handleClearForm = () => {
    form.reset({
      name: '',
      email: '',
      country: 'IN',
      phone: '',
      altPhone: '',
      travelPurpose: '',
      dateOfBirth: undefined,
      gender: undefined,
      nationality: 'Indian',
      preferredDestination: '',
      preferredTravelDates: {
        from: undefined,
        to: undefined,
      },
      tripDestinations: [],
      services: [],
      additionalServices: [],
      preferences: '',
      status: 'prospect',
      visaStatus: '',
      pax: 1,
      companions: [],
      assignedEmployees: [],
      organizationId: '',
    });
    if(!client){
        clearSavedData();
    }
  };
  
  const formLabelClass = isPublicForm ? "text-white/90" : "";
  const formInputClass = isPublicForm ? "bg-white/20 border-white/30 text-white placeholder:text-white/60" : "";
  const formSelectTriggerClass = isPublicForm ? "bg-white/20 border-white/30 text-white" : "";
  const formSelectContentClass = isPublicForm ? "bg-gray-800 text-white" : "";
  const formRadioLabelClass = isPublicForm ? "text-white/90 font-normal" : "font-normal";

  const DatePicker = ({ field, isPublicForm }: { field: any, isPublicForm?: boolean }) => {
    const [open, setOpen] = React.useState(false);
    
    const rawStartDate = form.getValues('preferredTravelDates.from');
    const startDate = rawStartDate ? new Date(rawStartDate) : null;
    const isValidStartDate = startDate && !isNaN(startDate.getTime());
    
    const date = field.value ? new Date(field.value) : null;
    const isValidDate = date && !isNaN(date.getTime());

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <FormControl>
                    <Button
                        variant={'outline'}
                        className={cn('w-full pl-3 text-left font-normal', !isValidDate && 'text-muted-foreground', formSelectTriggerClass)}
                    >
                        {isValidDate ? format(date, 'PPP') : <span>Pick a date</span>}
                        <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                    </Button>
                </FormControl>
            </PopoverTrigger>
            <PopoverContent className={cn("w-auto p-0", isPublicForm && "dark")} align="start">
                <Calendar
                    mode="single"
                    selected={isValidDate ? date : undefined}
                    onSelect={(selectedDate) => {
                        field.onChange(selectedDate);
                        
                        if (field.name === 'preferredTravelDates.from') {
                            const rawEndDate = form.getValues('preferredTravelDates.to');
                            const endDate = rawEndDate ? new Date(rawEndDate) : null;
                            if (endDate && selectedDate && endDate < selectedDate) {
                                form.setValue('preferredTravelDates.to', undefined);
                            }
                        }
                        
                        if (selectedDate) setOpen(false);
                    }}
                    disabled={(d) => {
                        const today = new Date();
                        today.setHours(0, 0, 0, 0);
                        if (field.name === 'preferredTravelDates.to' && isValidStartDate && startDate) {
                            return d < startDate;
                        }
                        return d < today;
                    }}
                    initialFocus
                />
            </PopoverContent>
        </Popover>
    );
  };

  const BirthDatePicker = ({ field, isPublicForm }: { field: any, isPublicForm?: boolean }) => {
    const [open, setOpen] = React.useState(false);
    const currentYear = new Date().getFullYear();

    const date = field.value ? new Date(field.value) : null;
    const isValidDate = date && !isNaN(date.getTime());

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <FormControl>
                    <Button
                        variant={'outline'}
                        className={cn('w-full pl-3 text-left font-normal', !isValidDate && 'text-muted-foreground', formSelectTriggerClass)}
                    >
                        {isValidDate ? format(date, 'PPP') : <span>Pick a date</span>}
                        <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                    </Button>
                </FormControl>
            </PopoverTrigger>
            <PopoverContent className={cn("w-auto p-0", isPublicForm && "dark")} align="start">
                <Calendar
                    mode="single"
                    selected={isValidDate ? date : undefined}
                    onSelect={(d) => {
                        field.onChange(d);
                        if (d) setOpen(false);
                    }}
                    disabled={(d) => d > new Date()}
                    captionLayout="dropdown-buttons"
                    fromYear={1900}
                    toYear={currentYear}
                    defaultMonth={isValidDate && date ? date : new Date(currentYear - 30, 0, 1)}
                    initialFocus
                />
            </PopoverContent>
        </Popover>
    );
  };
  

  const sectionClass = "p-6 space-y-4";
  const sectionTitleClass = cn("text-sm font-semibold", isPublicForm ? "text-white" : "text-foreground");
  const sectionDescClass = cn("text-xs mt-0.5", isPublicForm ? "text-white/60" : "text-muted-foreground");

  return (
    <Form {...form}>
      <form ref={(node) => { formInnerRef.current = node; if (typeof ref === 'function') ref(node); else if (ref) ref.current = node; }} id="client-form" onSubmit={form.handleSubmit(handleSubmit, handleInvalid)} className="space-y-6">
        <div className={cn(
          "rounded-xl border overflow-hidden divide-y",
          isPublicForm ? "bg-white/10 backdrop-blur-md border-white/20 divide-white/10" : "bg-card divide-border"
        )}>

        <div className={sectionClass}>
            <div className="flex items-start justify-between gap-2">
                <div>
                    <p className={sectionTitleClass}>Contact Information</p>
                    <p className={sectionDescClass}>Provide the main contact details for the client.</p>
                </div>
                {!isPublicForm && (
                    <Button type="button" variant="ghost" size="sm" tabIndex={-1} onClick={handleClearForm} className="text-destructive hover:text-destructive shrink-0 h-7 px-2 text-xs">
                        Clear Form
                    </Button>
                )}
            </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                        control={form.control}
                        name="name"
                        render={({ field }) => (
                        <FormItem className="flex flex-col">
                            <FormLabel className={formLabelClass}>Name *</FormLabel>
                            <FormControl>
                            <Input {...field} className={formInputClass}/>
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="email"
                        render={({ field }) => (
                        <FormItem className="flex flex-col">
                            <FormLabel className={formLabelClass}>Email</FormLabel>
                            <FormControl>
                            <Input type="email" {...field} className={formInputClass}/>
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                        )}
                    />
                </div>

                {!isPublicForm && (
                    <FormField
                        control={form.control}
                        name="doNotEmail"
                        render={({ field }) => (
                            <FormItem className="flex flex-row items-center gap-2 space-y-0">
                                <FormControl>
                                    <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                                </FormControl>
                                <FormLabel className={`${formLabelClass} !mt-0`}>Do Not Email (exclude from bulk email campaigns)</FormLabel>
                            </FormItem>
                        )}
                    />
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                     <FormField
                        control={form.control}
                        name="country"
                        render={({ field }) => (
                            <FormItem className="flex flex-col">
                            <FormLabel className={formLabelClass}>Country</FormLabel>
                            <Combobox
                                field={field}
                                data={countryOptions}
                                placeholder="Select country"
                                isPublicForm={isPublicForm}
                            />
                            <FormMessage />
                            </FormItem>
                        )}
                        />
                    <FormField
                    control={form.control}
                    name="phone"
                    render={({ field }) => (
                        <FormItem className="flex flex-col">
                        <FormLabel className={formLabelClass}>Phone *</FormLabel>
                        <FormControl>
                            <Input
                            type="tel"
                            placeholder="Phone number"
                            {...field}
                            value={field.value ?? ''}
                            className={formInputClass}
                            />
                        </FormControl>
                        <FormMessage />
                        </FormItem>
                    )}
                    />
                    <FormField
                    control={form.control}
                    name="altPhone"
                    render={({ field }) => (
                        <FormItem className="flex flex-col">
                        <FormLabel className={formLabelClass}>Alternate Phone</FormLabel>
                        <FormControl>
                            <Input
                            type="tel"
                            placeholder="Alternate contact number"
                            {...field}
                            value={field.value ?? ''}
                            className={formInputClass}
                            />
                        </FormControl>
                        <FormMessage />
                        </FormItem>
                    )}
                    />
                </div>
        </div>

        <div className={sectionClass}>
            <div>
                <p className={sectionTitleClass}>Personal Details</p>
                <p className={sectionDescClass}>Enter the client's personal information.</p>
            </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                        control={form.control}
                        name="dateOfBirth"
                        render={({ field }) => (
                        <FormItem className="flex flex-col">
                            <FormLabel className={formLabelClass}>Date of Birth</FormLabel>
                            <BirthDatePicker field={field} isPublicForm={isPublicForm} />
                            <FormMessage />
                        </FormItem>
                        )}
                    />
                        <FormField
                            control={form.control}
                            name="gender"
                            render={({ field }) => (
                            <FormItem className="flex flex-col">
                                <FormLabel className={formLabelClass}>Gender</FormLabel>
                                <div className="flex gap-2 flex-wrap">
                                  {[
                                    { value: 'male',   label: 'Male'   },
                                    { value: 'female', label: 'Female' },
                                    { value: 'other',  label: 'Other'  },
                                  ].map(({ value, label }) => (
                                    <button
                                      key={value}
                                      type="button"
                                      tabIndex={-1}
                                      onClick={() => field.onChange(field.value === value ? undefined : value)}
                                      className={cn(
                                        'rounded-full border px-3 py-1 text-sm font-medium transition-colors',
                                        field.value === value
                                          ? 'bg-primary text-primary-foreground border-primary'
                                          : isPublicForm
                                            ? 'border-white/30 text-white/80 hover:bg-white/10'
                                            : 'border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                                      )}
                                    >
                                      {label}
                                    </button>
                                  ))}
                                </div>
                                <FormMessage />
                            </FormItem>
                            )}
                        />
                    </div>
                     <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField
                            control={form.control}
                            name="pax"
                            render={({ field }) => (
                                <FormItem className="flex flex-col">
                                    <FormLabel className={formLabelClass}>PAX (Total Travelers)</FormLabel>
                                    <FormControl>
                                        <Input type="number" min={1} {...field} className={formInputClass}/>
                                    </FormControl>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="nationality"
                            render={({ field }) => (
                            <FormItem className="flex flex-col">
                                <FormLabel className={formLabelClass}>Nationality</FormLabel>
                                <Combobox field={field} data={nationalities} placeholder="Select nationality" isPublicForm={isPublicForm} />
                                <FormMessage />
                            </FormItem>
                            )}
                        />
                    </div>
                     <div className="space-y-2">
                        <div>
                            <p className={cn('text-sm font-medium leading-none', formLabelClass)}>Companions</p>
                            <p className={cn("text-sm mt-1", isPublicForm ? 'text-white/70' : 'text-muted-foreground')}>
                                Add details of people travelling with the client.
                            </p>
                        </div>
                        <div className="space-y-2">
                            {fields.map((field, index) => (
                            <div key={field.id} className="flex items-start gap-2">
                                <FormField
                                control={form.control}
                                name={`companions.${index}.name`}
                                render={({ field }) => (
                                    <FormItem className="flex-1">
                                    <FormControl>
                                        <Input placeholder={`Companion ${index + 1} Name`} {...field} className={formInputClass} />
                                    </FormControl>
                                    <FormMessage />
                                    </FormItem>
                                )}
                                />
                                <FormField
                                control={form.control}
                                name={`companions.${index}.type`}
                                render={({ field }) => (
                                    <FormItem className="w-32">
                                    <Select onValueChange={field.onChange} value={field.value ?? 'adult'}>
                                        <FormControl>
                                            <SelectTrigger className={formSelectTriggerClass}>
                                                <SelectValue placeholder="Type" />
                                            </SelectTrigger>
                                        </FormControl>
                                        <SelectContent className={formSelectContentClass}>
                                            <SelectItem value="adult">Adult</SelectItem>
                                            <SelectItem value="child">Child</SelectItem>
                                            <SelectItem value="infant">Infant</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                    </FormItem>
                                )}
                                />
                                <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => remove(index)}
                                className={cn('mt-0.5 shrink-0', isPublicForm ? 'text-white/80 hover:text-white' : '', 'hover:bg-destructive/10 hover:text-destructive')}
                                >
                                <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                            ))}
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            tabIndex={-1}
                            onClick={() => append({ name: "", type: "adult" })}
                        >
                            <PlusCircle className="mr-2 h-4 w-4" />
                            Add Companion
                        </Button>
                    </div>
        </div>

        <div className={sectionClass}>
            <div>
                <p className={sectionTitleClass}>Travel Preferences</p>
                <p className={sectionDescClass}>Help us understand what the client is looking for.</p>
            </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                    {/* Travel Purpose */}
                    <FormField
                        control={form.control}
                        name="travelPurpose"
                        render={({ field }) => (
                        <FormItem className="flex flex-col">
                            <FormLabel className={formLabelClass}>Travel Purpose</FormLabel>
                            <div className="flex flex-wrap gap-2 pt-1">
                              {[
                                { value: 'tourism',  label: 'Tourist'  },
                                { value: 'business', label: 'Business' },
                                { value: 'visit',    label: 'Visit'    },
                              ].map(({ value, label }) => (
                                <button
                                  key={value}
                                  type="button"
                                  tabIndex={-1}
                                  onClick={() => field.onChange(field.value === value ? '' : value)}
                                  className={cn(
                                    'rounded-full border px-3 py-1 text-sm font-medium transition-colors',
                                    field.value === value
                                      ? 'bg-primary text-primary-foreground border-primary'
                                      : isPublicForm
                                        ? 'border-white/30 text-white/80 hover:bg-white/10'
                                        : 'border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                                  )}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            <FormMessage />
                        </FormItem>
                        )}
                    />

                    {/* Preferred Destination */}
                    <FormField
                        control={form.control}
                        name="preferredDestination"
                        render={({ field }) => (
                        <FormItem className="flex flex-col">
                            <FormLabel className={formLabelClass}>
                            Preferred Destination(s)
                            </FormLabel>

                            <FormControl>
                            <Combobox
                                field={field}
                                data={countryNames}
                                placeholder="Select destination"
                                isPublicForm={isPublicForm}
                            />
                            </FormControl>

                            <FormMessage />
                        </FormItem>
                        )}
                    />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                        control={form.control}
                        name="preferredTravelDates.from"
                        render={({ field }) => (
                            <FormItem className="flex flex-col">
                            <FormLabel className={formLabelClass}>Preferred Start Date</FormLabel>
                                <DatePicker field={field} isPublicForm={isPublicForm} />
                            <FormMessage />
                            </FormItem>
                        )}
                    />
                    <FormField
                        control={form.control}
                        name="preferredTravelDates.to"
                        render={({ field }) => (
                            <FormItem className="flex flex-col">
                            <FormLabel className={formLabelClass}>Preferred End Date</FormLabel>
                                <DatePicker field={field} isPublicForm={isPublicForm} />
                            <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>

                <div className="space-y-2">
                    <div>
                        <p className={cn('text-sm font-medium leading-none', formLabelClass)}>Trip Destinations</p>
                        <p className={cn("text-sm mt-1", isPublicForm ? 'text-white/70' : 'text-muted-foreground')}>
                            Add each country the client will visit on this trip, with dates.
                        </p>
                    </div>
                    <div className="space-y-3">
                        {tripFields.map((tripField, index) => (
                            <div key={tripField.id} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end rounded-lg border p-3">
                                <FormField
                                    control={form.control}
                                    name={`tripDestinations.${index}.destination`}
                                    render={({ field }) => (
                                        <FormItem className="flex flex-col">
                                            <FormLabel className={formLabelClass}>Destination</FormLabel>
                                            <FormControl>
                                                <Combobox field={field} data={countryNames} placeholder="Select country" isPublicForm={isPublicForm} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name={`tripDestinations.${index}.from`}
                                    render={({ field }) => (
                                        <FormItem className="flex flex-col">
                                            <FormLabel className={formLabelClass}>From</FormLabel>
                                            <DatePicker field={field} isPublicForm={isPublicForm} />
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                                <FormField
                                    control={form.control}
                                    name={`tripDestinations.${index}.to`}
                                    render={({ field }) => (
                                        <FormItem className="flex flex-col">
                                            <FormLabel className={formLabelClass}>To</FormLabel>
                                            <DatePicker field={field} isPublicForm={isPublicForm} />
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => removeTrip(index)}
                                    className={cn(isPublicForm ? 'text-white/80 hover:text-white' : '', 'hover:bg-destructive/10 hover:text-destructive')}
                                >
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                        ))}
                    </div>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        tabIndex={-1}
                        onClick={() => appendTrip({ destination: '', from: undefined, to: undefined })}
                    >
                        <PlusCircle className="mr-2 h-4 w-4" />
                        Add Destination
                    </Button>
                </div>
        </div>

        <div className={sectionClass}>
            <div>
                <p className={sectionTitleClass}>Services</p>
                <p className={sectionDescClass}>Select the services the client is interested in.</p>
            </div>
                <FormField
                control={form.control}
                name="services"
                render={({ field }) => (
                    <FormItem className="space-y-3">
                        <FormLabel className={formLabelClass}>Service Type</FormLabel>
                        <FormDescription className={isPublicForm ? 'text-white/70' : ''}>
                            Select one or more services the client needs.
                        </FormDescription>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {SERVICE_OPTIONS.map((option) => {
                                const current = field.value || [];
                                const checked = current.includes(option.value);
                                return (
                                    <div key={option.value} className="flex items-center space-x-3 space-y-0">
                                        <Checkbox
                                            id={`service-${option.value}`}
                                            checked={checked}
                                            onCheckedChange={(isChecked) => {
                                                field.onChange(
                                                    isChecked
                                                        ? [...current, option.value]
                                                        : current.filter((v) => v !== option.value)
                                                );
                                            }}
                                        />
                                        <Label htmlFor={`service-${option.value}`} className={formRadioLabelClass}>
                                            {option.label}
                                        </Label>
                                    </div>
                                );
                            })}
                        </div>
                        <FormMessage />
                    </FormItem>
                )}
                />

                <div className="space-y-2">
                    <p className={cn('text-sm font-medium leading-none', formLabelClass)}>Additional Services</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <FormField
                        control={form.control}
                        name="additionalServices"
                        render={() => (
                            <FormItem className="flex flex-row items-center space-x-3 space-y-0">
                            <FormControl><Checkbox onCheckedChange={(checked) => {
                                const current = form.getValues('additionalServices') || [];
                                return checked ? form.setValue('additionalServices', [...current, 'travelInsurance']) : form.setValue('additionalServices', current.filter(v => v !== 'travelInsurance'))
                            }} /></FormControl>
                            <FormLabel className={formRadioLabelClass}>Travel Insurance</FormLabel>
                            </FormItem>
                        )} />
                        <FormField
                        control={form.control}
                        name="additionalServices"
                        render={() => (
                            <FormItem className="flex flex-row items-center space-x-3 space-y-0">
                            <FormControl><Checkbox onCheckedChange={(checked) => {
                                const current = form.getValues('additionalServices') || [];
                                return checked ? form.setValue('additionalServices', [...current, 'airportPickup']) : form.setValue('additionalServices', current.filter(v => v !== 'airportPickup'))
                            }} /></FormControl>
                            <FormLabel className={formRadioLabelClass}>Airport Pickup</FormLabel>
                            </FormItem>
                        )} />
                        <FormField
                        control={form.control}
                        name="additionalServices"
                        render={() => (
                            <FormItem className="flex flex-row items-center space-x-3 space-y-0">
                            <FormControl><Checkbox onCheckedChange={(checked) => {
                                const current = form.getValues('additionalServices') || [];
                                return checked ? form.setValue('additionalServices', [...current, 'localTours']) : form.setValue('additionalServices', current.filter(v => v !== 'localTours'))
                            }} /></FormControl>
                            <FormLabel className={formRadioLabelClass}>Local Tours</FormLabel>
                            </FormItem>
                        )} />
                    </div>
                </div>

                <FormField
                control={form.control}
                name="preferences"
                render={({ field }) => (
                    <FormItem>
                    <FormLabel className={formLabelClass}>Additional Notes or Preferences</FormLabel>
                    <FormControl>
                        <Textarea placeholder="List previous countries & years visited, or any other preferences..." {...field} className={formInputClass}/>
                    </FormControl>
                    <FormMessage />
                    </FormItem>
                )}
                />
        </div>

        {canAssign && (
        <div className={sectionClass}>
            <div>
                <p className={sectionTitleClass}>Assignment</p>
                <p className={sectionDescClass}>Assign this client to an employee who will handle it.</p>
            </div>
                <FormField
                    control={form.control}
                    name="assignedEmployees"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel className={formLabelClass}>Assigned Employees</FormLabel>
                            <div className="space-y-2">
                                {staffUsers.map((u) => (
                                    <div key={u.id} className="flex items-center space-x-2">
                                        <input
                                            type="checkbox"
                                            id={`employee-${u.id}`}
                                            checked={field.value?.includes(u.id) || false}
                                            onChange={(e) => {
                                                const currentValue = field.value || [];
                                                if (e.target.checked) {
                                                    field.onChange([...currentValue, u.id]);
                                                } else {
                                                    field.onChange(currentValue.filter((id: string) => id !== u.id));
                                                }
                                            }}
                                            className="h-4 w-4 rounded border-gray-300"
                                        />
                                        <label
                                            htmlFor={`employee-${u.id}`}
                                            className={`text-sm ${isPublicForm ? 'text-white' : 'text-gray-700'}`}
                                        >
                                            {u.name}
                                        </label>
                                    </div>
                                ))}
                            </div>
                            <FormMessage />
                        </FormItem>
                    )}
                />
        </div>
        )}

        {!isPublicForm && (
        <div className={sectionClass}>
            <div>
                <p className={sectionTitleClass}>Internal Details</p>
                <p className={sectionDescClass}>Status and tracking information for internal use.</p>
            </div>
                    <FormField
                        control={form.control}
                        name="organizationId"
                        render={({ field }) => (
                            <FormItem className="flex flex-col">
                                <FormLabel>Organization</FormLabel>
                                <Select onValueChange={field.onChange} value={field.value || NO_ORG}>
                                    <FormControl>
                                        <SelectTrigger>
                                            <SelectValue placeholder="No organization (individual)" />
                                        </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                        <SelectItem value={NO_ORG}>No organization (individual)</SelectItem>
                                        {organizations.map((o) => (
                                            <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                                <FormDescription>Link this client to a corporate organization, or leave as an individual.</FormDescription>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField
                        control={form.control}
                        name="status"
                        render={({ field }) => (
                            <FormItem className="flex flex-col">
                            <FormLabel>Status</FormLabel>
                            <Select onValueChange={field.onChange} defaultValue={field.value}>
                                <FormControl>
                                <SelectTrigger>
                                    <SelectValue placeholder="Select a status" />
                                </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                <SelectItem value="prospect">Prospect</SelectItem>
                                <SelectItem value="lead">Lead</SelectItem>
                                <SelectItem value="active">Active</SelectItem>
                                <SelectItem value="inactive">Inactive</SelectItem>
                                </SelectContent>
                            </Select>
                            <FormMessage />
                            </FormItem>
                        )}
                        />
                        <FormField
                            control={form.control}
                            name="visaStatus"
                            render={({ field }) => (
                                <FormItem className="flex flex-col">
                                <FormLabel>Visa Status</FormLabel>
                                <Select onValueChange={field.onChange} defaultValue={field.value}>
                                    <FormControl>
                                    <SelectTrigger>
                                        <SelectValue placeholder="Select visa status" />
                                    </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                    <SelectItem value="toStart">To Start</SelectItem>
                                    <SelectItem value="inProcess">In Process</SelectItem>
                                    <SelectItem value="applied">Applied</SelectItem>
                                    <SelectItem value="approved">Approved</SelectItem>
                                    <SelectItem value="rejected">Rejected</SelectItem>
                                    <SelectItem value="completed">Completed</SelectItem>
                                    </SelectContent>
                                </Select>
                                <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>
        </div>
        )}

        </div>{/* end unified card */}

        {isPublicForm ? (
             <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white" size="lg" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isSubmitting ? 'Submitting...' : 'Submit Inquiry'}
             </Button>
        ) : (
            <DialogFooter className="sticky bottom-0 z-20 -mx-6 -mb-4 border-t bg-background px-6 py-4">
                <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>
                <Button type="submit" disabled={isSubmitting} form="client-form">
                    {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {client ? 'Save Changes' : 'Save Client'}
                </Button>
            </DialogFooter>
        )}
      </form>
    </Form>
  );
});

ClientForm.displayName = "ClientForm";


