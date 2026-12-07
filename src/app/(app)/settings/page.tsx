'use client';

import { PageHeader } from '@/components/common/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmailAccountsTab } from '@/components/settings/email-accounts-tab';
import { WhatsAppAccountsTab } from '@/components/settings/whatsapp-accounts-tab';
import { AuditLogTab } from '@/components/settings/audit-log-tab';
import { CompanyProfileTab } from '@/components/settings/company-profile-tab';
import { MediaLibraryTab } from '@/components/settings/media-library-tab';
import { ItineraryThemeTab } from '@/components/settings/itinerary-theme-tab';

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Connected accounts and integrations." />

      <Tabs defaultValue="company" className="mt-2">
        <TabsList style={{ '--tab-glow': 'rgba(139,92,246,0.5)', '--tab-glow-text': 'rgb(109,40,217)', '--tab-active-bg': 'rgba(139,92,246,0.12)' } as React.CSSProperties}>
          <TabsTrigger value="company">Company Profile</TabsTrigger>
          <TabsTrigger value="media">Media Library</TabsTrigger>
          <TabsTrigger value="email-accounts">Email Accounts</TabsTrigger>
          <TabsTrigger value="whatsapp-accounts">WhatsApp Accounts</TabsTrigger>
          <TabsTrigger value="itinerary-theme">Itinerary Theme</TabsTrigger>
          <TabsTrigger value="audit-log">Audit Log</TabsTrigger>
        </TabsList>
        <TabsContent value="company" className="mt-4">
          <CompanyProfileTab />
        </TabsContent>
        <TabsContent value="media" className="mt-4">
          <MediaLibraryTab />
        </TabsContent>
        <TabsContent value="email-accounts" className="mt-4">
          <EmailAccountsTab />
        </TabsContent>
        <TabsContent value="whatsapp-accounts" className="mt-4">
          <WhatsAppAccountsTab />
        </TabsContent>
        <TabsContent value="itinerary-theme" className="mt-4">
          <ItineraryThemeTab />
        </TabsContent>
        <TabsContent value="audit-log" className="mt-4">
          <AuditLogTab />
        </TabsContent>
      </Tabs>
    </>
  );
}
