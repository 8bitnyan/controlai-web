'use client';

import React from 'react';
import { PortRowEditor } from './port-row-editor';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';

export function PortSectionsEditor() {
  return <div className="space-y-4">
    <p className="text-xs text-muted-foreground">연결 용량은 포트별 Advanced 메뉴의 maxCount 필드에서 설정합니다.</p>
    <section className="space-y-2">
      <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Inputs</h4>
      <PortRowEditor direction="in" />
    </section>
    <section className="space-y-2">
      <h4 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Outputs</h4>
      <PortRowEditor direction="out" />
    </section>
    <Accordion type="single" collapsible>
      <AccordionItem value="bidir">
        <AccordionTrigger className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Bidirectional ports (advanced)</AccordionTrigger>
        <AccordionContent>
          <PortRowEditor direction="bidir" />
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  </div>;
}
