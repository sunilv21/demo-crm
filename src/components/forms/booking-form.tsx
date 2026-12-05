'use client';

import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import {
  CalendarIcon,
  Check,
  ChevronsUpDown,
  Package,
  Plane,
  Bed,
  Car,
  MapPinned,
  Phone,
  PlusCircle,
  Stamp,
  X,
} from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { cn, formatINR } from '@/lib/utils';
import { format } from 'date-fns';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';
import type { Booking, Client, Hotel } from '@/lib/types';
import { useAppUser, useCollection, useFirestore, useMemoFirebase, useUser, addDocumentNonBlocking } from '@/firebase';
import { setDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { addDoc, collection, doc, query, serverTimestamp, where } from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { HotelPicker } from '@/components/bookings/hotel-picker';
import { HotelForm } from '@/components/forms/hotel-form';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const formSchema = z.object({
  clientId: z.string().optional(),
  newClientName: z.string().optional(),
  destination: z.string().optional(),
  startDate: z.date({
    required_error: 'Start date is required.',
  }),
  endDate: z.date().optional(),
  total: z.coerce.number().min(0).optional(),
  supplierCost: z.coerce.number().min(0).optional(),
  bookingType: z.enum([
    'flight',
    'hotel',
    'car',
    'activity',
    'visa',
    'package',
    'other',
  ]),
  visaStatus: z.enum(['toStart', 'inProcess', 'applied', 'approved', 'rejected', 'completed']).optional(),
  status: z.enum([
    'draft',
    'pending',
    'hold',
    'confirmed',
    'cancelled',
  ]),
  amountPaid: z.coerce.number().optional(),
  supplierName: z.string().optional(),
  remarks: z.string().optional(),
  isOneWay: z.boolean().optional(),
  hasLayover: z.boolean().optional(),
  layoverAirport: z.string().optional(),
  bookingPortal: z.string().optional(),
  isMultiCity: z.boolean().optional(),
  sectors: z
    .array(
      z.object({
        origin: z.string().optional(),
        destination: z.string().optional(),
        departure: z.string().optional(),
        cabinClass: z.string().optional(),
        flightNumber: z.string().optional(),
        airportCode: z.string().optional(),
      })
    )
    .optional(),
  visaApplicants: z
    .array(
      z.object({
        name: z.string().optional(),
        passportNumber: z.string().optional(),
        validFrom: z.string().optional(),
        validUntil: z.string().optional(),
      })
    )
    .optional(),
  hotelGuests: z
    .array(z.object({ name: z.string().optional() }))
    .optional(),
  flightPassengers: z
    .array(z.object({ name: z.string().optional() }))
    .optional(),
  details: z.record(z.any()).optional(),
}).refine(
  (data) => !!data.clientId || !!data.newClientName?.trim(),
  { message: 'Select an existing customer or add a new one.', path: ['clientId'] }
).refine(
  (data) => {
    if (!data.endDate || !data.startDate) return true;
    // Compared as plain year/month/day triples (not raw Date instants) so a
    // same-day end date (e.g. a same-day transfer pickup & drop) always
    // passes, even if either Date object happens to carry a non-midnight
    // time-of-day.
    const e = data.endDate;
    const s = data.startDate;
    const end = new Date(e.getFullYear(), e.getMonth(), e.getDate());
    const start = new Date(s.getFullYear(), s.getMonth(), s.getDate());
    return end >= start;
  },
  { message: 'End date must be on or after the start date.', path: ['endDate'] }
);

const emptySector = {
  origin: '',
  destination: '',
  departure: '',
  cabinClass: 'economy',
  flightNumber: '',
  airportCode: '',
};

type BookingFormValues = z.infer<typeof formSchema>;

interface BookingFormProps {
  onSubmit: (data: Omit<Booking, 'id'>) => void;
  booking?: Booking;
  clientId?: string;
  clientName?: string;
  packageGroupId?: string;
  onStepChange?: (step: 1 | 2) => void;
}

export function BookingForm({ onSubmit, booking, clientId, clientName: initialClientName, packageGroupId, onStepChange }: BookingFormProps) {
  const { user } = useUser();
  const { canViewRevenue, isAdminOrManager } = useAppUser();
  const firestore = useFirestore();
  const [isStartDatePickerOpen, setIsStartDatePickerOpen] = useState(false);
  const [isEndDatePickerOpen, setIsEndDatePickerOpen] = useState(false);
  const [addingNewClient, setAddingNewClient] = useState(false);
  const [clientComboOpen, setClientComboOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(booking ? 2 : 1);
  const goToStep = (s: 1 | 2) => { setStep(s); onStepChange?.(s); };
  const [syncDatesToClient, setSyncDatesToClient] = useState(true);
  const [datesFromClient, setDatesFromClient] = useState(false);
  const [linkToPackage, setLinkToPackage] = useState(!!packageGroupId);
  const [selectedPackageId, setSelectedPackageId] = useState<string>(packageGroupId || '');

  // Non-admins may only list their own clients (server-enforced).
  const clientsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    if (!isAdminOrManager) {
      if (!user) return null;
      return query(collection(firestore, 'clients'), where('assignedEmployees', 'array-contains', user.uid));
    }
    return collection(firestore, 'clients');
  }, [firestore, isAdminOrManager, user]);
  const { data: clients, isLoading: isLoadingClients } = useCollection<Client>(clientsQuery);

  const form = useForm<BookingFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      clientId: booking?.clientId || clientId || '',
      newClientName: '',
      destination: booking?.destination || '',
      startDate: booking ? new Date(booking.startDate) : new Date(),
      endDate: booking?.endDate ? new Date(booking.endDate) : undefined,
      total: booking?.total || undefined,
      supplierCost: booking?.supplierCost || undefined,
      // 'pending' is the legacy name for 'hold' — normalise so the dropdown shows it.
      status: (booking?.status === 'pending' ? 'hold' : booking?.status) || 'draft',
      bookingType: booking?.bookingType || 'flight',
      visaStatus: booking?.visaStatus || undefined,
      amountPaid: booking?.amountPaid || 0,
      supplierName: booking?.supplierName || '',
      remarks: booking?.remarks || '',
      isOneWay: booking?.isOneWay || false,
      hasLayover: booking?.hasLayover || false,
      layoverAirport: booking?.layoverAirport || '',
      bookingPortal: booking?.bookingPortal || '',
      isMultiCity: booking?.isMultiCity || false,
      sectors: booking?.sectors || [],
      visaApplicants: booking?.visaApplicants || [],
      hotelGuests: booking?.hotelGuests || [],
      flightPassengers: booking?.flightPassengers || [],
      details: booking?.bookingDetails || {},
    },
  });

  const {
    fields: sectorFields,
    append: appendSector,
    remove: removeSector,
  } = useFieldArray({
    control: form.control,
    name: 'sectors',
  });

  const {
    fields: applicantFields,
    append: appendApplicant,
    remove: removeApplicant,
  } = useFieldArray({
    control: form.control,
    name: 'visaApplicants',
  });

  const {
    fields: guestFields,
    append: appendGuest,
    remove: removeGuest,
  } = useFieldArray({
    control: form.control,
    name: 'hotelGuests',
  });

  const {
    fields: passengerFields,
    append: appendPassenger,
    remove: removePassenger,
  } = useFieldArray({
    control: form.control,
    name: 'flightPassengers',
  });

  const selectedBookingType = form.watch('bookingType');
  const isOneWay = form.watch('isOneWay');

  // Saved hotels (Hotel Master) — loaded only while the Hotel tab is active,
  // so a selection can auto-fill the manual fields below instead of retyping.
  const [isAddHotelOpen, setIsAddHotelOpen] = useState(false);
  const hotelsQuery = useMemoFirebase(() => {
    if (!firestore || selectedBookingType !== 'hotel') return null;
    return query(collection(firestore, 'hotels'), where('active', '==', true));
  }, [firestore, selectedBookingType]);
  const { data: savedHotels, isLoading: isLoadingHotels } = useCollection<Hotel>(hotelsQuery);

  // Package bookings for this client — shown in the "Link to Package" picker.
  const packageBookingsQuery = useMemoFirebase(() => {
    const resolvedClientId = clientId || form.getValues('clientId');
    if (!firestore || !resolvedClientId) return null;
    return query(
      collection(firestore, 'bookings'),
      where('clientId', '==', resolvedClientId),
      where('bookingType', '==', 'package'),
    );
  }, [firestore, clientId]);
  const { data: clientPackages } = useCollection<Booking>(packageBookingsQuery);

  const applyHotel = (hotel: Hotel) => {
    form.setValue('details.hotelId', hotel.id);
    form.setValue('details.hotelName', hotel.name);
    form.setValue('details.hotelAddress', hotel.address || '');
    form.setValue('details.hotelTel', hotel.phone || '');
    form.setValue('details.city', hotel.city || '');
    form.setValue('details.country', hotel.country || '');
  };

  const handleAddHotel = async (data: Partial<Hotel>) => {
    if (!firestore) return;
    const ref = await addDocumentNonBlocking(collection(firestore, 'hotels'), data);
    setIsAddHotelOpen(false);
    if (ref) applyHotel({ id: ref.id, ...data } as Hotel);
  };

  // When Visa is chosen, ensure at least one applicant row is present.
  useEffect(() => {
    if (selectedBookingType === 'visa' && applicantFields.length === 0) {
      appendApplicant({ name: '', passportNumber: '', validFrom: '', validUntil: '' });
    }
  }, [selectedBookingType, applicantFields.length, appendApplicant]);

  // Auto-fill travel dates from client's preferred dates when package is selected.
  const watchedClientId = form.watch('clientId');
  useEffect(() => {
    if (selectedBookingType !== 'package' || !clients || !watchedClientId) return;
    const client = clients.find(c => c.id === watchedClientId);
    if (!client?.preferredTravelDates) return;
    const { from, to } = client.preferredTravelDates;
    if (from) form.setValue('startDate', new Date(from));
    if (to)   form.setValue('endDate',   new Date(to));
    if (from || to) setDatesFromClient(true);
  // Run only when the client selection or booking type changes, not on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedClientId, selectedBookingType, clients]);

  // Only show endDate if NOT (flight AND one-way) and NOT activity
  // Visa validity is captured per applicant, so no booking-level end date.
  const showEndDate =
    !(selectedBookingType === 'flight' && isOneWay) &&
    selectedBookingType !== 'activity' &&
    selectedBookingType !== 'visa';

  // Cost breakdown: profit = what the customer pays − what the booking costs us
  const bookingPrice = Number(form.watch('supplierCost')) || 0;
  const customerPrice = Number(form.watch('total')) || 0;
  const profit = customerPrice - bookingPrice;
  const profitMargin = customerPrice > 0 ? (profit / customerPrice) * 100 : 0;

  async function handleSubmit(values: BookingFormValues) {
    const progressMap = {
      draft: 10,
      pending: 50,
      hold: 50,
      confirmed: 100,
      cancelled: 0,
    };

    if (!user) {
      console.error("User is not authenticated. Cannot submit form.");
      return;
    }

    let resolvedClientId = values.clientId;
    let clientName = initialClientName;

    // If the user typed a new customer name, create the client first and use its id.
    const newName = values.newClientName?.trim();
    if (addingNewClient && newName && firestore) {
      const clientRef = await addDoc(collection(firestore, 'clients'), {
        name: newName,
        status: 'prospect',
        avatar: '',
        nationality: 'Indian',
        // The creator owns the client they add inline (shows in their client list).
        assignedEmployees: [user.uid],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: user.uid,
        updatedBy: user.uid,
      });
      resolvedClientId = clientRef.id;
      clientName = newName;
    }

    if (!clientName) {
      clientName = clients?.find(c => c.id === resolvedClientId)?.name || 'Unknown Client';
    }

    const auditFields = booking
      ? {
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        }
      : {
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          createdBy: user.uid,
          updatedBy: user.uid,
        };

    // A flight with a departure date but no return date is a one-way trip —
    // record that so it never renders a phantom return date.
    const isOneWay =
      values.bookingType === 'flight' ? (values.isOneWay || !values.endDate) : values.isOneWay;

    // Revenue attribution: the first AGENT to add pricing claims ownership.
    // Preserve any existing owner; otherwise, if the current user is an agent and
    // this booking has a price, they become the owning sales agent.
    const hasPricing = (values.total ?? 0) > 0 || (values.supplierCost ?? 0) > 0;
    const agentId = booking?.agentId || (canViewRevenue && user && hasPricing ? user.uid : undefined);

    const payload: Record<string, any> = {
      ...values,
      isOneWay,
      clientId: resolvedClientId,
      clientName,
      startDate: values.startDate.toISOString(),
      endDate: values.endDate ? values.endDate.toISOString() : null,
      total: values.total ?? 0,
      supplierCost: values.supplierCost ?? 0,
      profit: (values.total ?? 0) - (values.supplierCost ?? 0),
      progress: progressMap[values.status] ?? 0,
      ...(agentId ? { agentId } : {}),
      ...(selectedPackageId ? { packageGroupId: selectedPackageId, packageIsPrimary: false } : {}),
      ...(linkToPackage ? { total: 0 } : {}),
      ...auditFields,
    };

    // `newClientName` is a form-only helper, not a booking field.
    delete payload.newClientName;

    // Move the type-specific `details` into `bookingDetails`, dropping empties.
    const rawDetails = (values.details || {}) as Record<string, any>;
    const cleanedDetails: Record<string, any> = {};
    Object.keys(rawDetails).forEach((key) => {
      const v = rawDetails[key];
      if (v !== undefined && v !== null && v !== '') {
        cleanedDetails[key] = v;
      }
    });
    delete payload.details;
    payload.bookingDetails = cleanedDetails;

    // Firestore rejects `undefined` field values — drop them so the write succeeds.
    Object.keys(payload).forEach((key) => {
      if (payload[key] === undefined) {
        delete payload[key];
      }
    });

    // Sync travel dates back to the client's preferred dates when it's a package booking.
    if (values.bookingType === 'package' && syncDatesToClient && resolvedClientId && firestore) {
      const clientRef = doc(firestore, 'clients', resolvedClientId);
      setDocumentNonBlocking(clientRef, {
        preferredTravelDates: {
          from: values.startDate.toISOString(),
          to: values.endDate ? values.endDate.toISOString() : null,
        },
        updatedAt: serverTimestamp(),
      }, { merge: true });
    }

    onSubmit(payload as Omit<Booking, 'id'>);
  }

  // Inline "Add to Package" header element — rendered on every detail section's header row.
  const PackageCheckHeader = selectedBookingType !== 'package' ? (
    <div className="ml-auto flex flex-col items-end gap-1">
      <label className="flex items-center gap-2 text-sm font-normal cursor-pointer select-none text-muted-foreground hover:text-foreground transition-colors">
        <Checkbox
          checked={linkToPackage}
          onCheckedChange={(checked) => {
            setLinkToPackage(!!checked);
            if (!checked) setSelectedPackageId('');
          }}
        />
        <Package className="h-3.5 w-3.5" />
        Add to Package
      </label>
      {linkToPackage && (
        <div className="mt-2 w-56 space-y-1.5">
          {(!clientPackages || clientPackages.length === 0) ? (
            <p className="text-xs text-muted-foreground italic">No package bookings found.</p>
          ) : (
            clientPackages.map((pkg) => {
              const isSelected = selectedPackageId === (pkg.packageGroupId || pkg.id);
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => setSelectedPackageId(isSelected ? '' : (pkg.packageGroupId || pkg.id))}
                  className={cn(
                    'flex items-center gap-2 w-full rounded-md border px-2.5 py-1.5 text-xs transition-all text-left',
                    isSelected ? 'border-primary bg-primary/5 text-primary' : 'border-border hover:border-primary/50 hover:bg-accent'
                  )}
                >
                  <div className={cn('h-3.5 w-3.5 rounded-sm border flex items-center justify-center shrink-0', isSelected ? 'bg-primary border-primary' : 'border-muted-foreground')}>
                    {isSelected && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
                  </div>
                  <span className="flex-1 truncate font-medium">{pkg.destination || 'Package'}</span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  ) : null;

  const BOOKING_TYPES = [
    { value: 'flight',   label: 'Flight',    icon: Plane },
    { value: 'hotel',    label: 'Hotel',     icon: Bed },
    { value: 'car',      label: 'Transfer',  icon: Car },
    { value: 'activity', label: 'Activity',  icon: MapPinned },
    { value: 'visa',     label: 'Visa',      icon: Stamp },
    { value: 'package',  label: 'Package',   icon: Package },
    { value: 'other',    label: 'Other',     icon: PlusCircle },
  ] as const;

  if (step === 1) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">Select a booking type to continue</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {BOOKING_TYPES.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                form.setValue('bookingType', value);
                goToStep(2);
              }}
              className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-border bg-background p-5 text-sm font-medium transition-all hover:border-primary hover:bg-primary/5 hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <Icon className="h-7 w-7" />
              {label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(handleSubmit)} id="booking-form" className="space-y-4">

        <FormField
          control={form.control}
          name="clientId"
          render={({ field }) => (
            <FormItem>
              <div className="flex items-center gap-2 flex-wrap">
                <FormLabel className="shrink-0">Customer</FormLabel>
                <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                  <FormControl className="flex-1">
                    {addingNewClient && !clientId ? (
                      <Input placeholder="Enter new customer name" {...form.register('newClientName')} />
                    ) : (
                      <Popover open={clientComboOpen} onOpenChange={setClientComboOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            role="combobox"
                            aria-expanded={clientComboOpen}
                            disabled={!!clientId || isLoadingClients}
                            className="w-full justify-between font-normal"
                          >
                            {field.value
                              ? (() => { const c = clients?.find(c => c.id === field.value); return c ? <span>{c.name}{c.phone && <span className="ml-2 text-muted-foreground text-xs">{c.phone}</span>}</span> : 'Select a customer'; })()
                              : (isLoadingClients ? 'Loading...' : 'Search customer...')}
                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[300px] p-0" align="start">
                          <Command>
                            <CommandInput placeholder="Search by name or phone..." />
                            <CommandList>
                              <CommandEmpty>No customer found.</CommandEmpty>
                              <CommandGroup>
                                {clients?.map((c) => (
                                  <CommandItem
                                    key={c.id}
                                    value={`${c.name} ${c.phone ?? ''}`}
                                    onSelect={() => { field.onChange(c.id); setClientComboOpen(false); }}
                                  >
                                    <Check className={cn('mr-2 h-4 w-4 shrink-0', field.value === c.id ? 'opacity-100' : 'opacity-0')} />
                                    <div className="flex flex-col">
                                      <span>{c.name}</span>
                                      {c.phone && <span className="text-xs text-muted-foreground flex items-center gap-1"><Phone className="h-3 w-3" />{c.phone}</span>}
                                    </div>
                                  </CommandItem>
                                ))}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                    )}
                  </FormControl>
                  {!clientId && (
                    <Button type="button" variant="link" className="h-auto p-0 text-xs shrink-0"
                      onClick={() => { const next = !addingNewClient; setAddingNewClient(next); field.onChange(''); form.setValue('newClientName', ''); }}>
                      {addingNewClient ? 'Select existing' : '+ Add new'}
                    </Button>
                  )}
                </div>
                {!booking && (
                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    {(() => { const t = BOOKING_TYPES.find(t => t.value === selectedBookingType); const Icon = t?.icon ?? Plane; return <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary"><Icon className="h-3 w-3" />{t?.label}</span>; })()}
                    <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => goToStep(1)}>Change</button>
                  </div>
                )}
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* bookingType is set in step 1; hidden input keeps it in the form */}
        <input type="hidden" {...form.register('bookingType')} />

        {selectedBookingType === 'flight' && (
          <div className="border rounded-lg p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-semibold text-base">Flight Details</h3>
              {PackageCheckHeader}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <Input placeholder="Airline" {...form.register('details.airline')} />
              <Input placeholder="PNR Number" {...form.register('details.pnr')} />
              {!form.watch('isMultiCity') && (
                <div className="col-span-full grid grid-cols-2 gap-2">
                  <Input placeholder="Departure Airport" {...form.register('details.departureAirport')} />
                  <Input placeholder="Arrival Airport" {...form.register('details.arrivalAirport')} />
                </div>
              )}
              <div className="col-span-full grid grid-cols-2 gap-2 items-end">
                <Input placeholder="Booking Portal" {...form.register('bookingPortal')} />
                <div>
                  <p className="text-sm font-medium mb-1">Cabin Class</p>
                  <Tabs
                    value={form.watch('details.cabinClass') || 'economy'}
                    onValueChange={(val) => form.setValue('details.cabinClass', val)}
                  >
                    <TabsList className="w-full h-10">
                      <TabsTrigger value="economy" className="flex-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Economy</TabsTrigger>
                      <TabsTrigger value="business" className="flex-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Business</TabsTrigger>
                      <TabsTrigger value="first" className="flex-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">First Class</TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <div className="flex items-center space-x-2">
                <Checkbox
                  checked={form.watch('isOneWay')}
                  onCheckedChange={(checked) => form.setValue('isOneWay', checked as boolean)}
                />
                <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                  One Way
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  checked={form.watch('hasLayover')}
                  onCheckedChange={(checked) => {
                    const isChecked = checked as boolean;
                    form.setValue('hasLayover', isChecked);
                    if (!isChecked) {
                      form.setValue('layoverAirport', '');
                    }
                  }}
                />
                <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                  Has Layover
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  checked={form.watch('isMultiCity')}
                  onCheckedChange={(checked) => {
                    const isChecked = checked as boolean;
                    form.setValue('isMultiCity', isChecked);
                    if (isChecked && sectorFields.length === 0) {
                      appendSector(emptySector);
                      appendSector(emptySector);
                    }
                  }}
                />
                <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                  Multi City
                </label>
              </div>
            </div>

            {form.watch('hasLayover') && (
              <Input placeholder="Layover Airport" {...form.register('layoverAirport')} />
            )}

            {form.watch('isMultiCity') && (
              <div className="space-y-3 pt-2">
                <h4 className="font-medium text-sm">Sectors</h4>
                {sectorFields.map((sectorField, index) => (
                  <div
                    key={sectorField.id}
                    className="grid grid-cols-1 md:grid-cols-6 gap-2 items-center"
                  >
                    <Input
                      placeholder="Enter Origin"
                      {...form.register(`sectors.${index}.origin`)}
                    />
                    <Input
                      placeholder="Enter Destination"
                      {...form.register(`sectors.${index}.destination`)}
                    />
                    <Input
                      type="date"
                      {...form.register(`sectors.${index}.departure`)}
                    />
                    <Tabs
                      value={form.watch(`sectors.${index}.cabinClass`) || 'economy'}
                      onValueChange={(val) => form.setValue(`sectors.${index}.cabinClass`, val)}
                    >
                      <TabsList className="w-full h-10">
                        <TabsTrigger value="economy" className="flex-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Economy</TabsTrigger>
                        <TabsTrigger value="business" className="flex-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">Business</TabsTrigger>
                        <TabsTrigger value="first" className="flex-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm">First Class</TabsTrigger>
                      </TabsList>
                    </Tabs>
                    <Input
                      placeholder="Ex : 9W123"
                      {...form.register(`sectors.${index}.flightNumber`)}
                    />
                    <div className="flex items-center gap-1">
                      <Input
                        placeholder="Ex : BOM"
                        {...form.register(`sectors.${index}.airportCode`)}
                      />
                      {sectorFields.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="shrink-0"
                          onClick={() => removeSector(index)}
                        >
                          <X className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => appendSector(emptySector)}
                >
                  <PlusCircle className="h-4 w-4 mr-2" />
                  Add Sector
                </Button>
              </div>
            )}

            {/* Dates */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <FormField
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel>Departure Date</FormLabel>
                    <Popover open={isStartDatePickerOpen} onOpenChange={setIsStartDatePickerOpen}>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button variant={'outline'} className={cn('w-full pl-3 text-left font-normal', !field.value && 'text-muted-foreground')}>
                            {field.value ? format(field.value, 'PPP') : <span>Pick a date</span>}
                            <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={field.value} onSelect={(date) => { field.onChange(date); const end = form.getValues('endDate'); if (date && end && end < date) form.setValue('endDate', undefined); setIsStartDatePickerOpen(false); }} initialFocus />
                      </PopoverContent>
                    </Popover>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {showEndDate && (
                <FormField
                  control={form.control}
                  name="endDate"
                  render={({ field }) => (
                    <FormItem className="flex flex-col">
                      <FormLabel>Return Date</FormLabel>
                      <Popover open={isEndDatePickerOpen} onOpenChange={setIsEndDatePickerOpen}>
                        <PopoverTrigger asChild>
                          <FormControl>
                            <Button variant={'outline'} className={cn('w-full pl-3 text-left font-normal', !field.value && 'text-muted-foreground')}>
                              {field.value ? format(field.value, 'PPP') : <span>Pick a date</span>}
                              <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                            </Button>
                          </FormControl>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar mode="single" selected={field.value} onSelect={(date) => { field.onChange(date); setIsEndDatePickerOpen(false); }} disabled={(date) => { const start = form.getValues('startDate'); if (!start) return false; const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); const s = new Date(start.getFullYear(), start.getMonth(), start.getDate()); return d < s; }} defaultMonth={form.getValues('startDate') || field.value} initialFocus />
                        </PopoverContent>
                      </Popover>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>

            {/* Passenger names — the traveller(s) the ticket is booked for */}
            <div className="space-y-1.5">
              <FormLabel className="text-sm">Passenger Names ({passengerFields.length})</FormLabel>
              {passengerFields.map((f, index) => (
                <div key={f.id} className="flex items-center gap-2">
                  <Input
                    placeholder={`Passenger ${index + 1} full name`}
                    {...form.register(`flightPassengers.${index}.name`)}
                  />
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => removePassenger(index)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => appendPassenger({ name: '' })}>
                <PlusCircle className="h-4 w-4 mr-2" />
                Add Passenger
              </Button>
            </div>
          </div>
        )}

        {selectedBookingType === 'hotel' && (
          <div className="border rounded-lg p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-semibold text-base">Hotel Details</h3>
              {PackageCheckHeader}
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <HotelPicker
                    hotels={savedHotels || []}
                    value={form.watch('details.hotelId')}
                    onSelect={applyHotel}
                    isLoading={isLoadingHotels}
                  />
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => setIsAddHotelOpen(true)}>
                  <PlusCircle className="h-4 w-4 mr-2" />
                  Add New Hotel
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Fills in the fields below, which stay editable for one-off changes.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <Input placeholder="Hotel Name" {...form.register('details.hotelName')} />
              <Input placeholder="Hotel Booking ID" {...form.register('details.hotelBookingId')} />
              <Input placeholder="City" {...form.register('details.city')} />
              <Input placeholder="Country" {...form.register('details.country')} />
              <Input placeholder="Hotel Address" {...form.register('details.hotelAddress')} />
              <Input placeholder="Hotel Telephone No." {...form.register('details.hotelTel')} />
              <Input placeholder="Room Type" {...form.register('details.roomType')} />
              <Input type="number" placeholder="Number Of Rooms" {...form.register('details.rooms')} />
              <Input type="number" placeholder="Number Of Guests" {...form.register('details.guests')} />
              <Input placeholder="Booking Portal" {...form.register('bookingPortal')} />
            </div>
            <div className="pt-1">
              <FormLabel className="text-sm">Meals Included</FormLabel>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2">
                {([
                  { key: 'breakfast', label: 'Breakfast' },
                  { key: 'lunch', label: 'Lunch' },
                  { key: 'dinner', label: 'Dinner' },
                ] as const).map((meal) => (
                  <div key={meal.key} className="flex items-center space-x-2">
                    <Checkbox
                      checked={!!form.watch(`details.${meal.key}`)}
                      onCheckedChange={(checked) => form.setValue(`details.${meal.key}`, checked as boolean)}
                    />
                    <label className="text-sm font-medium leading-none">{meal.label}</label>
                  </div>
                ))}
              </div>
            </div>

            {/* Guest names — printed on the voucher */}
            <div className="pt-1 space-y-2">
              <FormLabel className="text-sm">Guest Names ({guestFields.length})</FormLabel>
              {guestFields.map((f, index) => (
                <div key={f.id} className="flex items-center gap-2">
                  <Input
                    placeholder={`Guest ${index + 1} full name`}
                    {...form.register(`hotelGuests.${index}.name`)}
                  />
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => removeGuest(index)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => appendGuest({ name: '' })}>
                <PlusCircle className="h-4 w-4 mr-2" />
                Add Guest
              </Button>
            </div>

            <div className="pt-1 space-y-1">
              <FormLabel className="text-sm">Notes</FormLabel>
              <Textarea placeholder="Any additional notes for this booking" rows={3} {...form.register('remarks')} />
            </div>
          </div>
        )}

        {selectedBookingType === 'car' && (
          <div className="border rounded-lg p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-semibold text-base">Transfer Details</h3>
              {PackageCheckHeader}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              <Input placeholder="Rental Company" {...form.register('details.rentalCompany')} />
              <Input placeholder="Vehicle No." {...form.register('details.vehicleNo')} />
              <Input placeholder="Pickup Location" {...form.register('details.pickupLocation')} />
              <Input placeholder="Drop Location" {...form.register('details.dropLocation')} />
              <Input placeholder="Driver Name" {...form.register('details.driverName')} />
              <Input placeholder="Driver Contact" {...form.register('details.driverContact')} />
            </div>
            <div>
              <p className="text-sm font-medium mb-1">Vehicle Type</p>
              <Tabs
                value={form.watch('details.vehicleType') || 'car'}
                onValueChange={(val) => form.setValue('details.vehicleType', val)}
              >
                <TabsList className="w-full h-10">
                  {(['Car', 'Bus', 'Boat', 'Limo', 'Van'] as const).map((v) => (
                    <TabsTrigger
                      key={v}
                      value={v.toLowerCase()}
                      className="flex-1 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm"
                    >
                      {v}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          </div>
        )}

        {selectedBookingType === 'activity' && (
        <div className="border rounded-lg p-4 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-lg">Activity Details</h3>
            {PackageCheckHeader}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input placeholder="Activity Name" {...form.register('details.activityName')} />
            <Input placeholder="Location" {...form.register('details.location')} />
            <Input placeholder="Supplier Name" {...form.register('details.supplierName')} />
            <Input placeholder="Voucher Number" {...form.register('details.voucherNumber')} />
            <Input type="number" placeholder="Adults" {...form.register('details.adults')} />
            <Input type="number" placeholder="Children" {...form.register('details.children')} />
            <Input type="number" placeholder="Infants" {...form.register('details.infants')} />
            <Input placeholder="Pickup Point" {...form.register('details.pickupPoint')} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <FormLabel>Activity Date</FormLabel>
              <Input type="date" {...form.register('details.activityDate')} />
            </div>
            <div>
              <FormLabel>Activity Time</FormLabel>
              <Input type="time" {...form.register('details.activityTime')} />
            </div>
          </div>
        </div>
      )}

      {selectedBookingType === 'visa' && (
        <div className="border rounded-lg p-4 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-lg">Visa Details</h3>
            {PackageCheckHeader}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <FormLabel>Visa Type</FormLabel>
              <Select
                value={form.watch('details.visaType') || ''}
                onValueChange={(v) => form.setValue('details.visaType', v)}
              >
                <SelectTrigger><SelectValue placeholder="Select visa type" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Tourist">Tourist</SelectItem>
                  <SelectItem value="Business">Business</SelectItem>
                  <SelectItem value="Student">Student</SelectItem>
                  <SelectItem value="Work">Work</SelectItem>
                  <SelectItem value="Transit">Transit</SelectItem>
                  <SelectItem value="Medical">Medical</SelectItem>
                  <SelectItem value="Family / Dependent">Family / Dependent</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <FormLabel>Processing</FormLabel>
              <Select
                value={form.watch('details.processingType') || ''}
                onValueChange={(v) => form.setValue('details.processingType', v)}
              >
                <SelectTrigger><SelectValue placeholder="Select processing" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Normal">Normal</SelectItem>
                  <SelectItem value="Express">Express</SelectItem>
                  <SelectItem value="Super Express">Super Express</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <FormLabel>Entry Type</FormLabel>
              <Select
                value={form.watch('details.entryType') || ''}
                onValueChange={(v) => form.setValue('details.entryType', v)}
              >
                <SelectTrigger><SelectValue placeholder="Select entry type" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Single">Single Entry</SelectItem>
                  <SelectItem value="Double">Double Entry</SelectItem>
                  <SelectItem value="Multiple">Multiple Entry</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <FormLabel>Country</FormLabel>
              <Input placeholder="Country" {...form.register('details.country')} />
            </div>
            <div className="space-y-1">
              <FormLabel>Application / Reference No.</FormLabel>
              <Input placeholder="Application / Reference Number" {...form.register('details.applicationNumber')} />
            </div>
            <div className="space-y-1">
              <FormLabel>Supplier Name</FormLabel>
              <Input placeholder="Supplier Name" {...form.register('details.supplierName')} />
            </div>
          </div>

          {/* Per-applicant details */}
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <FormLabel className="text-base">Applicants ({applicantFields.length})</FormLabel>
            </div>
            {applicantFields.map((f, index) => (
              <div key={f.id} className="rounded-md border p-3 space-y-3 bg-muted/30">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-muted-foreground">Applicant {index + 1}</span>
                  {applicantFields.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => removeApplicant(index)}>
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <FormLabel className="text-xs">Full Name</FormLabel>
                    <Input placeholder="As on passport" {...form.register(`visaApplicants.${index}.name`)} />
                  </div>
                  <div className="space-y-1">
                    <FormLabel className="text-xs">Passport Number</FormLabel>
                    <Input placeholder="Passport Number" {...form.register(`visaApplicants.${index}.passportNumber`)} />
                  </div>
                  <div className="space-y-1">
                    <FormLabel className="text-xs">Valid From</FormLabel>
                    <Input type="date" {...form.register(`visaApplicants.${index}.validFrom`)} />
                  </div>
                  <div className="space-y-1">
                    <FormLabel className="text-xs">Valid Until</FormLabel>
                    <Input type="date" {...form.register(`visaApplicants.${index}.validUntil`)} />
                  </div>
                </div>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => appendApplicant({ name: '', passportNumber: '', validFrom: '', validUntil: '' })}
            >
              <PlusCircle className="h-4 w-4 mr-2" />
              Add Applicant
            </Button>
          </div>
        </div>
      )}

      {selectedBookingType === 'package' && (
        <div className="border rounded-lg p-3 space-y-3">
          <h3 className="font-semibold text-base">Package Details</h3>

          {/* Service selector */}
          <div>
            <p className="text-sm font-medium mb-2">Included Services</p>
            <div className="flex flex-wrap gap-2">
              {([
                { value: 'flight',   label: 'Flight',   icon: Plane },
                { value: 'hotel',    label: 'Hotel',    icon: Bed },
                { value: 'visa',     label: 'Visa',     icon: Stamp },
                { value: 'transfer', label: 'Transfer', icon: Car },
                { value: 'activity', label: 'Activity', icon: MapPinned },
                { value: 'other',    label: 'Other',    icon: PlusCircle },
              ] as const).map(({ value, label, icon: Icon }) => {
                const selected: boolean = ((form.watch('details.packageServices') as string[]) || []).includes(value);
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      const current: string[] = (form.getValues('details.packageServices') as string[]) || [];
                      form.setValue('details.packageServices', selected ? current.filter(s => s !== value) : [...current, value]);
                    }}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium border transition-all',
                      selected
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-background text-muted-foreground border-border hover:border-primary hover:text-primary'
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <Input placeholder="Package Name" {...form.register('details.packageName')} />
            <Input placeholder="Destination(s)" {...form.register('destination')} />
            {(() => {
              const start = form.watch('startDate');
              const end = form.watch('endDate');
              const nights = start && end
                ? Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000))
                : null;
              return (
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    tabIndex={-1}
                    value={nights !== null ? `${nights} night${nights !== 1 ? 's' : ''}` : '—'}
                    className="cursor-default text-muted-foreground bg-muted/40"
                    placeholder="Nights (from travel dates)"
                  />
                </div>
              );
            })()}
            <Input type="number" placeholder="No. of Pax" {...form.register('details.pax')} />
          </div>

          <Textarea placeholder="Package inclusions / notes…" rows={2} {...form.register('remarks')} />

          <div className="flex items-start gap-2 bg-muted/50 rounded-md px-3 py-2">
            <div className="flex-1 text-xs text-muted-foreground">
              {datesFromClient
                ? 'Travel dates auto-filled from this client\'s profile.'
                : 'Travel dates will be saved to the client\'s profile when you create this booking.'}
              {' '}Individual bookings (flights, hotels, etc.) are added separately and linked here.
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Checkbox
                id="syncDates"
                checked={syncDatesToClient}
                onCheckedChange={(v) => setSyncDatesToClient(v as boolean)}
              />
              <label htmlFor="syncDates" className="text-xs text-muted-foreground cursor-pointer whitespace-nowrap">
                Save dates to client
              </label>
            </div>
          </div>
        </div>
      )}

      {selectedBookingType === 'other' && (
        <div className="border rounded-lg p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-base">Other Booking</h3>
            {PackageCheckHeader}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <Input placeholder="Booking Name" {...form.register('details.bookingName')} />
            <Input placeholder="Reference Number" {...form.register('details.referenceNumber')} />
            <Input placeholder="Supplier" {...form.register('details.supplier')} />
            <Input placeholder="Description" {...form.register('details.description')} />
          </div>
        </div>
      )}

        {selectedBookingType !== 'flight' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="startDate"
              render={({ field }) => (
                <FormItem className="flex flex-col">
                  <FormLabel>
                    {selectedBookingType === 'hotel' ? 'Check In' : selectedBookingType === 'car' ? 'Pickup Date' : selectedBookingType === 'activity' ? 'Activity Date' : selectedBookingType === 'visa' ? 'Application Date' : selectedBookingType === 'package' ? 'Travel Start Date' : 'Booking Date'}
                  </FormLabel>
                  <Popover open={isStartDatePickerOpen} onOpenChange={setIsStartDatePickerOpen}>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button variant={'outline'} className={cn('w-full pl-3 text-left font-normal', !field.value && 'text-muted-foreground')}>
                          {field.value ? format(field.value, 'PPP') : <span>Pick a date</span>}
                          <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar mode="single" selected={field.value} onSelect={(date) => { field.onChange(date); const end = form.getValues('endDate'); if (date && end && end < date) form.setValue('endDate', undefined); setIsStartDatePickerOpen(false); }} initialFocus />
                    </PopoverContent>
                  </Popover>
                  <FormMessage />
                </FormItem>
              )}
            />
            {showEndDate && (
              <FormField
                control={form.control}
                name="endDate"
                render={({ field }) => (
                  <FormItem className="flex flex-col">
                    <FormLabel>
                      {selectedBookingType === 'hotel' ? 'Check Out' : selectedBookingType === 'car' ? 'Drop Date' : selectedBookingType === 'package' ? 'Travel End Date' : selectedBookingType === 'other' ? 'Valid Until' : 'Return Date'}
                    </FormLabel>
                    <Popover open={isEndDatePickerOpen} onOpenChange={setIsEndDatePickerOpen}>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button variant={'outline'} className={cn('w-full pl-3 text-left font-normal', !field.value && 'text-muted-foreground')}>
                            {field.value ? format(field.value, 'PPP') : <span>Pick a date</span>}
                            <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar mode="single" selected={field.value} onSelect={(date) => { field.onChange(date); setIsEndDatePickerOpen(false); }} disabled={(date) => { const start = form.getValues('startDate'); if (!start) return false; const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); const s = new Date(start.getFullYear(), start.getMonth(), start.getDate()); return d < s; }} defaultMonth={form.getValues('startDate') || field.value} initialFocus />
                      </PopoverContent>
                    </Popover>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </div>
        )}


        {canViewRevenue && (
        <div className="border rounded-lg p-4 space-y-4">
          <h3 className="font-semibold text-lg">Cost Breakdown</h3>
          {linkToPackage && (
            <p className="text-xs text-muted-foreground bg-muted/50 rounded px-3 py-2">
              Selling price is set on the package. Enter only the booking cost for this service.
            </p>
          )}
          <div className={(selectedBookingType === 'package' || linkToPackage) ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 md:grid-cols-3 gap-4'}>
            {selectedBookingType !== 'package' && (
              <FormField
                control={form.control}
                name="supplierCost"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Booking Price (₹)</FormLabel>
                    <FormControl>
                      <Input type="number" placeholder="Cost to us" {...field} />
                    </FormControl>
                    {Number(field.value) > 0 && (
                      <p className="text-xs text-muted-foreground">₹ {formatINR(Number(field.value))}</p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {!linkToPackage && (
              <FormField
                control={form.control}
                name="total"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{selectedBookingType === 'package' ? 'Package Selling Price (₹)' : 'Customer Price (₹)'}</FormLabel>
                    <FormControl>
                      <Input type="number" placeholder={selectedBookingType === 'package' ? 'Total price charged to customer' : 'Price charged to customer'} {...field} />
                    </FormControl>
                    {Number(field.value) > 0 && (
                      <p className="text-xs text-muted-foreground">{formatINR(Number(field.value))}</p>
                    )}
                    {selectedBookingType === 'package' && (
                      <p className="text-xs text-muted-foreground">Service costs will be totalled automatically from individual bookings added under this package.</p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
            {selectedBookingType !== 'package' && !linkToPackage && (
              <FormItem>
                <FormLabel>Profit Margin</FormLabel>
                <FormControl>
                  <Input
                    readOnly
                    tabIndex={-1}
                    value={`₹ ${formatINR(profit)} (${profitMargin.toFixed(1)}%)`}
                    className={cn(
                      'font-semibold cursor-default',
                      profit > 0
                        ? 'text-green-600'
                        : profit < 0
                          ? 'text-red-600'
                          : 'text-muted-foreground'
                    )}
                  />
                </FormControl>
              </FormItem>
            )}
          </div>
        </div>
        )}
        {selectedBookingType === 'visa' && (
          <FormField
            control={form.control}
            name="visaStatus"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Visa / Application Status</FormLabel>
                <Select onValueChange={field.onChange} value={field.value ?? ''}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Select application status" />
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
        )}
        <FormField
          control={form.control}
          name="status"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Booking Status</FormLabel>
              <FormControl>
                <Tabs value={field.value} onValueChange={field.onChange}>
                  <TabsList className="w-full h-10">
                    <TabsTrigger value="draft"     className="flex-1 data-[state=active]:bg-muted-foreground data-[state=active]:text-background data-[state=active]:shadow-sm">Draft</TabsTrigger>
                    <TabsTrigger value="hold"      className="flex-1 data-[state=active]:bg-yellow-500 data-[state=active]:text-white data-[state=active]:shadow-sm">Hold</TabsTrigger>
                    <TabsTrigger value="confirmed" className="flex-1 data-[state=active]:bg-green-600 data-[state=active]:text-white data-[state=active]:shadow-sm">Confirmed</TabsTrigger>
                    <TabsTrigger value="cancelled" className="flex-1 data-[state=active]:bg-destructive data-[state=active]:text-destructive-foreground data-[state=active]:shadow-sm">Cancelled</TabsTrigger>
                  </TabsList>
                </Tabs>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </form>

      <Dialog open={isAddHotelOpen} onOpenChange={setIsAddHotelOpen}>
        <DialogContent className="md:max-w-2xl w-[95vw] max-h-[90vh] overflow-y-auto p-6">
          <DialogHeader>
            <DialogTitle>Add New Hotel</DialogTitle>
          </DialogHeader>
          <HotelForm onSubmit={handleAddHotel} onCancel={() => setIsAddHotelOpen(false)} />
        </DialogContent>
      </Dialog>
    </Form>
  );
}
