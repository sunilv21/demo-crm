'use client';

import { useCollection, useFirestore, useMemoFirebase } from '@/firebase';
import { collection, query, orderBy } from 'firebase/firestore';
import type { MessageSnippet } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface MessageSnippetsBarProps {
  /** Current value of the compose area (body / draft). */
  value: string;
  /** Called with the new full value after a snippet is inserted. */
  onChange: (newValue: string) => void;
  className?: string;
}

/**
 * A compact row of one-click greeting / ending chips above a compose area.
 * Greetings are prepended; endings are appended, each separated by a blank line.
 * Snippets are managed in Inbox → Templates tab.
 */
export function MessageSnippetsBar({ value, onChange, className }: MessageSnippetsBarProps) {
  const firestore = useFirestore();

  const snippetsQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'message_snippets'), orderBy('createdAt', 'asc'));
  }, [firestore]);
  const { data: snippets } = useCollection<MessageSnippet>(snippetsQuery);

  const greetings = (snippets || []).filter((s) => s.type === 'greeting');
  const endings = (snippets || []).filter((s) => s.type === 'ending');

  if (!greetings.length && !endings.length) return null;

  function insert(text: string, type: 'greeting' | 'ending') {
    if (type === 'greeting') {
      onChange(text + (value ? '\n\n' + value : ''));
    } else {
      onChange(value + (value ? '\n\n' : '') + text);
    }
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {greetings.length > 0 && (
        <>
          <span className="text-[11px] font-medium text-muted-foreground shrink-0">Greetings:</span>
          {greetings.map((s) => (
            <Button
              key={s.id}
              type="button"
              variant="outline"
              size="sm"
              className="h-6 px-2 text-xs rounded-full"
              onClick={() => insert(s.text, 'greeting')}
              title={s.text}
            >
              {s.name}
            </Button>
          ))}
        </>
      )}
      {greetings.length > 0 && endings.length > 0 && (
        <span className="text-muted-foreground/40 text-xs select-none">|</span>
      )}
      {endings.length > 0 && (
        <>
          <span className="text-[11px] font-medium text-muted-foreground shrink-0">Endings:</span>
          {endings.map((s) => (
            <Button
              key={s.id}
              type="button"
              variant="outline"
              size="sm"
              className="h-6 px-2 text-xs rounded-full"
              onClick={() => insert(s.text, 'ending')}
              title={s.text}
            >
              {s.name}
            </Button>
          ))}
        </>
      )}
    </div>
  );
}
