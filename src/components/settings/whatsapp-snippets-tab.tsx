'use client';

import { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PlusCircle, MoreHorizontal, Pencil, Trash2, MessageSquarePlus, MessageSquareQuote, Sparkles } from 'lucide-react';
import type { WhatsAppSnippet } from '@/lib/types';
import { useCollection, useFirestore, useUser, useMemoFirebase } from '@/firebase';
import { collection, doc, orderBy, query, serverTimestamp } from 'firebase/firestore';
import {
  addDocumentNonBlocking,
  setDocumentNonBlocking,
  deleteDocumentNonBlocking,
} from '@/firebase/non-blocking-updates';
import { useToast } from '@/hooks/use-toast';

type SnippetType = 'greeting' | 'closing';

const PRESET_GREETINGS: { label: string; text: string }[] = [
  { label: 'Hi', text: 'Hi {{customer_name}},' },
  { label: 'Hello', text: 'Hello {{customer_name}}, Greetings!' },
  { label: 'Dear', text: 'Dear {{customer_name}},' },
  { label: 'Good day', text: 'Good day {{customer_name}}, Hope you are doing well!' },
  { label: 'Namaste', text: 'Namaste {{customer_name}},' },
];

interface InlineFormState {
  id?: string;
  label: string;
  text: string;
}

function SnippetSection({
  type,
  snippets,
  isLoading,
  onAdd,
  onUpdate,
  onDelete,
}: {
  type: SnippetType;
  snippets: WhatsAppSnippet[];
  isLoading: boolean;
  onAdd: (type: SnippetType, label: string, text: string) => void;
  onUpdate: (id: string, label: string, text: string) => void;
  onDelete: (id: string) => void;
}) {
  const [form, setForm] = useState<InlineFormState | null>(null);
  const isGreeting = type === 'greeting';

  const title = isGreeting ? 'Greetings' : 'Closings';
  const Icon = isGreeting ? MessageSquarePlus : MessageSquareQuote;
  const placeholder = isGreeting
    ? 'Hi {{customer_name}}, Hope you are well!'
    : 'Thanks & Regards,\nYour Name\nTeam';

  const handleSave = () => {
    if (!form || !form.label.trim() || !form.text.trim()) return;
    if (form.id) {
      onUpdate(form.id, form.label.trim(), form.text.trim());
    } else {
      onAdd(type, form.label.trim(), form.text.trim());
    }
    setForm(null);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="h-4 w-4 text-muted-foreground" />
          {title}
        </CardTitle>
        {!form && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setForm({ label: '', text: '' })}
          >
            <PlusCircle className="mr-1.5 h-3.5 w-3.5" />
            Add
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        {isLoading && (
          <>
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </>
        )}

        {!isLoading && snippets.map((s) => (
          <div key={s.id}>
            {form?.id === s.id ? (
              <InlineForm
                form={form}
                placeholder={placeholder}
                onChange={setForm}
                onSave={handleSave}
                onCancel={() => setForm(null)}
              />
            ) : (
              <div className="flex items-start justify-between gap-2 rounded-lg border px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-tight">{s.label}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{s.text.replace(/\n/g, ' · ')}</p>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0">
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => setForm({ id: s.id, label: s.label, text: s.text })}>
                      <Pencil className="mr-2 h-4 w-4" />Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem className="text-destructive" onSelect={() => onDelete(s.id)}>
                      <Trash2 className="mr-2 h-4 w-4" />Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>
        ))}

        {/* New snippet form */}
        {form && !form.id && (
          <InlineForm
            form={form}
            placeholder={placeholder}
            onChange={setForm}
            onSave={handleSave}
            onCancel={() => setForm(null)}
          />
        )}

        {!isLoading && snippets.length === 0 && !form && (
          <p className="py-4 text-center text-xs text-muted-foreground">
            No {title.toLowerCase()} yet. Add one to use it in templates.
          </p>
        )}

        {/* Pre-built greeting starters */}
        {isGreeting && !form && (
          <div className="pt-2 border-t">
            <p className="mb-2 flex items-center gap-1 text-[11px] text-muted-foreground">
              <Sparkles className="h-3 w-3" />
              Quick-add greeting starters
            </p>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_GREETINGS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onAdd('greeting', preset.label, preset.text)}
                  className="inline-flex items-center rounded-full border border-dashed border-muted-foreground/40 bg-background px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                >
                  + {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const VARIABLES = [
  { label: 'Customer Name', value: '{{customer_name}}' },
];

function InlineForm({
  form,
  placeholder,
  onChange,
  onSave,
  onCancel,
}: {
  form: InlineFormState;
  placeholder: string;
  onChange: (f: InlineFormState) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function insertVariable(variable: string) {
    const el = textareaRef.current;
    if (!el) {
      onChange({ ...form, text: form.text + variable });
      return;
    }
    const start = el.selectionStart ?? form.text.length;
    const end   = el.selectionEnd   ?? form.text.length;
    const next  = form.text.slice(0, start) + variable + form.text.slice(end);
    onChange({ ...form, text: next });
    // Restore cursor after the inserted text
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + variable.length, start + variable.length);
    });
  }

  return (
    <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
      <Input
        placeholder="Label (e.g. John, Team)"
        value={form.label}
        onChange={(e) => onChange({ ...form, label: e.target.value })}
        className="h-8 text-sm"
      />

      {/* Textarea + variable chips */}
      <div className="space-y-1.5">
        <Textarea
          ref={textareaRef}
          rows={3}
          placeholder={placeholder}
          value={form.text}
          onChange={(e) => onChange({ ...form, text: e.target.value })}
          className="text-sm resize-none"
        />
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] text-muted-foreground">Insert variable:</span>
          {VARIABLES.map((v) => (
            <button
              key={v.value}
              type="button"
              onMouseDown={(e) => e.preventDefault()} // keep textarea focus
              onClick={() => insertVariable(v.value)}
              className="inline-flex items-center gap-1 rounded border border-dashed border-blue-400/60 bg-blue-50 dark:bg-blue-950/30 px-2 py-0.5 text-[11px] font-mono text-blue-600 dark:text-blue-400 hover:border-blue-500 hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors"
            >
              {'{{'}<span className="font-sans font-medium">{v.label}</span>{'}}'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-2 justify-end">
        <Button variant="outline" size="sm" onClick={onCancel}>Cancel</Button>
        <Button size="sm" onClick={onSave} disabled={!form.label.trim() || !form.text.trim()}>Save</Button>
      </div>
    </div>
  );
}

export function WhatsAppSnippetsTab() {
  const firestore = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const snippetsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'whatsapp_snippets'), orderBy('createdAt', 'asc'));
  }, [firestore]);
  const { data: snippets, isLoading } = useCollection<WhatsAppSnippet>(snippetsQuery);

  const greetings = (snippets ?? []).filter((s) => s.type === 'greeting');
  const closings = (snippets ?? []).filter((s) => s.type === 'closing');

  const handleAdd = (type: SnippetType, label: string, text: string) => {
    if (!firestore || !user) return;
    addDocumentNonBlocking(collection(firestore, 'whatsapp_snippets'), {
      type, label, text,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    toast({ title: 'Snippet added' });
  };

  const handleUpdate = (id: string, label: string, text: string) => {
    if (!firestore || !user) return;
    setDocumentNonBlocking(doc(firestore, 'whatsapp_snippets', id), {
      label, text,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    toast({ title: 'Snippet updated' });
  };

  const handleDelete = (id: string) => {
    if (!firestore) return;
    deleteDocumentNonBlocking(doc(firestore, 'whatsapp_snippets', id));
    toast({ variant: 'destructive', title: 'Snippet deleted' });
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <SnippetSection
        type="greeting"
        snippets={greetings}
        isLoading={isLoading}
        onAdd={handleAdd}
        onUpdate={handleUpdate}
        onDelete={handleDelete}
      />
      <SnippetSection
        type="closing"
        snippets={closings}
        isLoading={isLoading}
        onAdd={handleAdd}
        onUpdate={handleUpdate}
        onDelete={handleDelete}
      />
    </div>
  );
}
