"use client";

import { useState, type ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function SettingsTabsShell({
  studioTab,
  integrationsTab,
  appearanceTab,
}: {
  studioTab: ReactNode;
  integrationsTab: ReactNode;
  appearanceTab: ReactNode;
}) {
  const [activeTab, setActiveTab] = useState("studio");

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
      <TabsList>
        <TabsTrigger value="studio">Estúdio</TabsTrigger>
        <TabsTrigger value="integrations">Integrações</TabsTrigger>
        <TabsTrigger value="appearance">Aparência</TabsTrigger>
      </TabsList>

      <TabsContent value="studio" className="mt-0 space-y-6">
        {studioTab}
      </TabsContent>

      <TabsContent value="integrations" className="mt-0 space-y-6">
        {integrationsTab}
      </TabsContent>

      <TabsContent value="appearance" className="mt-0 space-y-6">
        {appearanceTab}
      </TabsContent>
    </Tabs>
  );
}
