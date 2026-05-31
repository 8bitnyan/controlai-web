'use client';

import React from 'react';
import { FormEvent, Suspense, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { t } from '@/lib/i18n/setup';
import { trpc } from '@/lib/trpc/client';

export default function SetupPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <SetupPageInner />
    </Suspense>
  );
}

function SetupPageInner() {
  const router = useRouter();
  const [name, setName] = useState('');
  const createOrg = trpc.org.create.useMutation({
    onSuccess: (result) => {
      router.push('/orgs/' + result.id + '/projects');
    },
  });

  const slug = useMemo(
    () => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48),
    [name],
  );

  const showSlugTaken = createOrg.error?.data?.code === 'CONFLICT';

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    createOrg.mutate({ name, slug });
  }

  return (
    <div className="w-full max-w-lg space-y-6 px-4">
      <Card>
        <CardHeader>
          <CardTitle>{t('setup.title')}</CardTitle>
          <CardDescription>{t('setup.poolDisclosure')}</CardDescription>
        </CardHeader>
        <form onSubmit={onSubmit}>
          <CardContent className="space-y-4">
            {showSlugTaken ? <div role="alert">{t('setup.slugTaken')}</div> : null}
            <div className="space-y-2">
              <Label htmlFor="org-name">{t('setup.orgName.label')}</Label>
              <Input
                id="org-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('setup.orgName.placeholder')}
                required
              />
              <p className="text-sm text-muted-foreground">
                {t('setup.slugHint')}: <span className="font-mono">{slug}</span>
              </p>
            </div>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={createOrg.isPending} className="w-full">
              {createOrg.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t('setup.submit')}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
