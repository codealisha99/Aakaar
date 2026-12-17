'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AakaarBrandMark } from '../AakaarBrandMark';
import { AccountError, type Dashboard, getDashboard, getToken, signOut } from '../../lib/account';
import { signInHref } from '../../lib/routes';
import { alert, button, container, cx, display } from '../ui';
import { SiteCard } from './SiteCard';

const REFRESH_WHILE_BUILDING_MS = 15_000;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function greeting(name: string | null): string {
  const first = name?.trim().split(/\s+/)[0];
  return first ? `Namaste, ${first}.` : 'Namaste.';
}

function summary({ usage, sites }: Dashboard) {
  if (usage.websites === 0) return null;
  const building = sites.filter((s) => s.state === 'building').length;
  return (
    <>
      You have <strong>{plural(usage.websites, 'website', 'websites')}</strong>.{' '}
      {usage.thisMonth > 0
        ? <>This month Aakaar has worked on them <strong>{plural(usage.thisMonth, 'time', 'times')}</strong>.</>
        : 'Aakaar hasn’t worked on them yet this month.'}
      {building > 0 && ` ${plural(building, 'website is', 'websites are')} being built as you read this.`}
    </>
  );
}

export function DashboardView() {
  const router = useRouter();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await getDashboard());
      setError(null);
    } catch (err) {
      if (err instanceof AccountError && err.status === 401) {
        router.replace(signInHref());
        return;
      }
      setError(err instanceof Error ? err.message : 'We could not load your websites.');
    }
  }, [router]);

  useEffect(() => {
    if (!getToken()) {
      router.replace(signInHref());
      return;
    }
    void load();
  }, [load, router]);

  // Keep "being built" cards honest without the owner having to refresh.
  const anyBuilding = data?.sites.some((s) => s.state === 'building') ?? false;
  useEffect(() => {
    if (!anyBuilding) return;
    const timer = window.setInterval(() => void load(), REFRESH_WHILE_BUILDING_MS);
    return () => window.clearInterval(timer);
  }, [anyBuilding, load]);

  const leave = async () => {
    await signOut();
    router.push('/');
  };

  const usage = data?.usage;
  return (
    <div className="min-h-screen bg-ivory">
      <header className="sticky top-0 z-10 border-b border-line bg-ivory/90 backdrop-blur-md">
        <div className={cx(container, 'flex items-center justify-between gap-3 py-3')}>
          <AakaarBrandMark compact />
          <div className="flex items-center gap-1.5">
            <button type="button" className={button('text', 'sm')} onClick={leave}>
              Sign out
            </button>
            <Link href="/discover" className={button('primary', 'sm')}>
              Build a new website
            </Link>
          </div>
        </div>
      </header>

      <main className={cx(container, 'pt-[clamp(36px,6vw,72px)] pb-24')}>
        {error && !data && (
          <div role="alert" className={cx(alert, 'items-center justify-between')}>
            <span>{error}</span>
            <button type="button" className={button('ghost', 'sm')} onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}

        {!data && !error && (
          <div aria-busy="true" aria-label="Loading your websites" className="animate-blink">
            <div className="mb-6 h-16 w-[min(420px,80%)] rounded-lg bg-surface" />
            <div className="mb-14 h-[22px] w-[min(560px,95%)] rounded-lg bg-surface" />
            <div className="h-60 rounded-lg bg-surface" />
          </div>
        )}

        {data && usage && (
          <>
            <h1 className={cx(display, 'mb-4 animate-rise text-[clamp(40px,6vw,72px)]')}>{greeting(data.user.name)}</h1>

            {usage.websites > 0 && (
              <>
                <p className="mb-10 max-w-[56ch] text-[clamp(17px,1.6vw,20px)] leading-normal text-ink-2 [&_strong]:text-ink">
                  {summary(data)}
                </p>
                <section aria-labelledby="usage-title">
                  <h2 id="usage-title" className="sr-only">
                    How much you have used
                  </h2>
                  <dl className="mb-16 grid border-t-2 border-ink sm:grid-cols-3">
                    {[
                      { n: usage.websites, one: 'website you own', many: 'websites you own' },
                      { n: usage.builds, one: 'time Aakaar built a site from scratch', many: 'times Aakaar built a site from scratch' },
                      { n: usage.changes, one: 'change Aakaar made for you', many: 'changes Aakaar made for you' },
                    ].map((item) => (
                      <div
                        key={item.many}
                        className="flex items-baseline gap-3.5 border-b border-line py-3.5 sm:flex-col sm:items-start sm:gap-1 sm:border-b-0 sm:py-0 sm:pt-[18px] sm:pr-5 sm:[&+&]:border-l sm:[&+&]:pl-5"
                      >
                        <dt className="order-2 text-[14.5px] leading-[1.45] text-ink-2">
                          {item.n === 1 ? item.one : item.many}
                        </dt>
                        <dd className="m-0 min-w-14 font-display text-[34px] leading-none font-extrabold wdth-90 sm:text-[44px]">
                          {item.n}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              </>
            )}

            {data.sites.length === 0 ? (
              <section className="rounded-xl border-[1.5px] border-dashed border-line-strong p-[clamp(32px,6vw,64px)] text-center">
                <h2 className={cx(display, 'mb-2.5 text-[clamp(28px,3.6vw,40px)]')}>Your first website starts here.</h2>
                <p className="mx-auto mb-6 max-w-[46ch] text-[16.5px] text-ink-2">
                  Tell Aakaar about your business by typing, speaking or sharing photos. Your website will appear on
                  this page as soon as it is ready.
                </p>
                <Link href="/discover" className={button('primary', 'lg')}>
                  Build my first website
                </Link>
              </section>
            ) : (
              <section aria-labelledby="sites-title">
                <h2 id="sites-title" className="mb-5 font-display text-[28px] font-extrabold tracking-[-0.02em] wdth-90">
                  Your websites
                </h2>
                <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-x-6 gap-y-7 p-0">
                  {data.sites.map((site) => (
                    <SiteCard key={site.projectId} site={site} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
