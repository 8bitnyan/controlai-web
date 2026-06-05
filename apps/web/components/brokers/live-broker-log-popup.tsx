'use client';

import { useState } from 'react';
import { ScrollText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { LiveBrokerLog } from '@/components/brokers/live-broker-log';

export function LiveBrokerLogPopup() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label="브로커 로그 열기"
        >
          <ScrollText className="h-4 w-4 mr-1.5" />
          브로커 로그
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[94vh] w-[96vw] max-w-[96vw] flex-col gap-3 sm:max-w-[96vw]">
        <DialogHeader>
          <DialogTitle>Live Broker Log</DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1">
          <LiveBrokerLog heightClassName="h-full" />
        </div>
      </DialogContent>
    </Dialog>
  );
}
