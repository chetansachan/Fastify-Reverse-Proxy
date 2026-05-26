import * as Tabs from '@radix-ui/react-tabs';
import type { ReactNode } from 'react';

export function TabsView({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: string; label: string; content: ReactNode }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Tabs.Root value={value} onValueChange={onChange}>
      <Tabs.List className="flex flex-wrap gap-1 rounded-sm border border-[#f0e3de]/15 bg-[#151414] p-1">
        {tabs.map((tab) => (
          <Tabs.Trigger
            key={tab.value}
            value={tab.value}
            className="rounded-xs px-3.5 py-1.5 text-xs font-medium text-[#9a9390] transition-all hover:text-white data-[state=active]:bg-[#ff5e1f] data-[state=active]:text-white data-[state=active]:shadow-sm focus-visible:outline-[#ff5e1f]"
          >
            {tab.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {tabs.map((tab) => (
        <Tabs.Content key={tab.value} value={tab.value} className="mt-3">
          {tab.content}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
