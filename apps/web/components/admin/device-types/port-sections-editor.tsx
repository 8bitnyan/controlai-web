'use client';

import React from 'react';
import { PortRowEditor } from './port-row-editor';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';

export function PortSectionsEditor({ knownTags }: { knownTags?: string[] }) {
  return <div className="space-y-4">
    <section className="space-y-2">
      <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Inputs</h4>
      <PortRowEditor direction="in" knownTags={knownTags} />
    </section>
    <section className="space-y-2">
      <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Outputs</h4>
      <PortRowEditor direction="out" knownTags={knownTags} />
    </section>
    <Accordion type="single" collapsible>
      <AccordionItem value="bidir">
        <AccordionTrigger className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Bidirectional ports (advanced)</AccordionTrigger>
        <AccordionContent>
          <PortRowEditor direction="bidir" knownTags={knownTags} />
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  </div>;
}
