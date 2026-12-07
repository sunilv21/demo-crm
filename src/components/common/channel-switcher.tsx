import Link from 'next/link';
import { Mail, MessageCircle, Smartphone } from 'lucide-react';
import { cn } from '@/lib/utils';

type Channel = {
  id: 'email' | 'whatsapp' | 'sms';
  label: string;
  icon: typeof Mail;
  href: string;
  disabled?: boolean;
};

const CHANNELS: Channel[] = [
  { id: 'email', label: 'Inbox', icon: Mail, href: '/inbox' },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, href: '/whatsapp' },
  { id: 'sms', label: 'SMS', icon: Smartphone, href: '#', disabled: true },
];

const CHANNEL_GLOW: Record<Channel['id'], string> = {
  email:    '#3b82f6', // blue
  whatsapp: '#25d366', // WhatsApp green
  sms:      '#eab308', // yellow
};

/**
 * Centered communication-channel switcher — sits above a channel's own
 * sub-navigation (e.g. Email's Inbox/Sent/Campaigns tabs). Email and
 * WhatsApp are live; SMS renders as a visible-but-disabled placeholder for
 * when that channel is added, so the page reads as "Communications" rather
 * than a single-channel inbox.
 */
export function ChannelSwitcher({ active }: { active: Channel['id'] }) {
  return (
    <div className="flex flex-col items-center gap-1 mb-6">
      <div className="inline-flex items-center gap-1 rounded-full border bg-muted/40 p-1">
        {CHANNELS.map((c) => {
          const Icon = c.icon;
          const isActive = c.id === active;
          const glowColor = CHANNEL_GLOW[c.id];
          const className = cn(
            'flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-medium transition-all duration-200',
            isActive
              ? 'bg-background text-foreground shadow-sm'
              : c.disabled
                ? 'text-muted-foreground/50 cursor-not-allowed'
                : 'text-muted-foreground hover:text-foreground'
          );
          const activeStyle = isActive
            ? {
                color: glowColor,
                boxShadow: `0 0 0 1px ${glowColor}40, 0 0 10px 2px ${glowColor}30`,
              }
            : undefined;
          const content = (
            <>
              <Icon className="h-4 w-4" />
              {c.label}
              {c.disabled && (
                <span className="text-[10px] font-normal uppercase tracking-wide text-muted-foreground/70">
                  Soon
                </span>
              )}
            </>
          );
          if (c.disabled) {
            return (
              <span key={c.id} title={`${c.label} — coming soon`} className={className} style={activeStyle}>
                {content}
              </span>
            );
          }
          return (
            <Link key={c.id} href={c.href} title={c.label} className={className} style={activeStyle}>
              {content}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
