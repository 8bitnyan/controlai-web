import * as React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Input } from '@/components/ui/input';
import { useForm } from 'react-hook-form';

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
}

if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => {};
}

describe('ui primitives smoke', () => {
  it('renders primitives without crash', () => {
    const FormSample = () => {
      const form = useForm<{ name: string }>({ defaultValues: { name: '' } });
      return (
        <Form {...form}>
          <form>
            <FormField control={form.control} name="name" render={({ field }) => (<FormItem><FormLabel>Name</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>)} />
          </form>
        </Form>
      );
    };
    render(<Accordion type="single" collapsible><AccordionItem value="a"><AccordionTrigger>One</AccordionTrigger><AccordionContent>Body</AccordionContent></AccordionItem></Accordion>);
    render(<Command><CommandInput placeholder="Search" /><CommandList><CommandItem>Item</CommandItem></CommandList></Command>);
    render(<Table><TableHeader><TableRow><TableHead>H</TableHead></TableRow></TableHeader><TableBody><TableRow><TableCell>C</TableCell></TableRow></TableBody></Table>);
    render(<Select><SelectTrigger><SelectValue placeholder="Pick" /></SelectTrigger><SelectContent><SelectItem value="one">One</SelectItem></SelectContent></Select>);
    render(<TooltipProvider><Tooltip><TooltipTrigger asChild><button type="button">Hover</button></TooltipTrigger><TooltipContent>Tip</TooltipContent></Tooltip></TooltipProvider>);
    render(<FormSample />);
    expect(true).toBe(true);
  });
});
