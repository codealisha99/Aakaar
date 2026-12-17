'use client';

import React, { useState } from 'react';
import { Panel } from './dev/bits';

const HEX = /^#(?:[0-9a-f]{3}){1,2}$/i;
import { useRouter } from 'next/navigation';

interface Props {
  apiUrl: string;
}

export function PromptSubmissionForm({ apiUrl }: Props) {
  const router = useRouter();
  const [businessName, setBusinessName] = useState('');
  const [industry, setIndustry] = useState('');
  const [description, setDescription] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [brandTone, setBrandTone] = useState('');
  const [productsText, setProductsText] = useState('');
  const [pagesText, setPagesText] = useState('/, /about, /contact');
  const [colorsText, setColorsText] = useState('#FBF7F0, #3B2314, #B85D3B, #6B705C, #2B2623');
  const [mode, setMode] = useState<'simulation' | 'live'>('simulation');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMorrowPreset = () => {
    setBusinessName('Morrow & Crumb');
    setIndustry('Artisan bakery and patisserie');
    setDescription(
      'Create a complete, distinctive website for Morrow & Crumb, a contemporary artisan bakery in Mysuru focused on small-batch baked goods, handcrafted presentation, and a warm editorial experience.'
    );
    setTargetAudience('Quality-conscious everyday customers and celebration/gifting buyers in Mysuru');
    setBrandTone('Warm, contemporary, thoughtful, refined, approachable');
    setProductsText(
      'Country Sourdough | Naturally leavened country-style loaf | INR 320\nButter Croissant | Flaky layered croissant | INR 150\nDark Chocolate Celebration Cake | Rich chocolate celebration cake | INR 1250'
    );
    setPagesText('/, /our-story, /menu, /celebration-cakes, /contact');
    setColorsText('#FBF7F0, #3B2314, #B85D3B, #6B705C, #2B2623');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const productsOrServices = productsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [name, desc, price] = line.split('|').map((s) => s.trim());
          return {
            name: name || 'Offering',
            description: desc || name || 'Custom offering',
            ...(price ? { price } : {}),
          };
        });

      const pagesRequested = pagesText
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);

      const brandColors = colorsText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);

      const res = await fetch(`${apiUrl}/generations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: businessName.trim(),
          goal: description.trim(),
          mode,
          businessSpec: {
            businessName: businessName.trim(),
            industry: industry.trim(),
            description: description.trim(),
            targetAudience: targetAudience.trim() || 'General visitors',
            brandTone: brandTone.trim() || 'Warm and refined',
            productsOrServices:
              productsOrServices.length > 0
                ? productsOrServices
                : [{ name: 'Primary Offering', description: description.trim() }],
            pagesRequested: pagesRequested.length > 0 ? pagesRequested : ['/'],
            brandColors,
          },
        }),
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(payload?.message || `API returned HTTP ${res.status}`);
      }
      if (!payload?.generationId) {
        throw new Error('API response did not include generationId.');
      }
      router.push(`/sites/${payload.generationId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  };

  const swatches = colorsText
    .split(',')
    .map((c) => c.trim())
    .filter((c) => HEX.test(c));

  return (
    <Panel
      title="New generation"
      id="new-gen"
      actions={
        <button type="button" onClick={loadMorrowPreset} className="dv-btn dv-btn--ghost dv-btn--sm">
          Load Morrow &amp; Crumb fixture
        </button>
      }
    >
      <form onSubmit={handleSubmit} className="dv-form">
        <div className="dv-row">
          <label className="dv-field">
            <span>Business name</span>
            <input required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Morrow & Crumb" />
          </label>
          <label className="dv-field">
            <span>Industry</span>
            <input required value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="Artisan bakery" />
          </label>
        </div>

        <label className="dv-field">
          <span>Brief</span>
          <textarea
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the business, identity, pages and experience to generate"
          />
        </label>

        <div className="dv-row">
          <label className="dv-field">
            <span>Target audience</span>
            <input value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} placeholder="Local customers, gift buyers" />
          </label>
          <label className="dv-field">
            <span>Brand tone</span>
            <input value={brandTone} onChange={(e) => setBrandTone(e.target.value)} placeholder="Warm, editorial, refined" />
          </label>
        </div>

        <label className="dv-field">
          <span>
            Products or services <em>one per line: name | description | price</em>
          </span>
          <textarea
            rows={3}
            value={productsText}
            onChange={(e) => setProductsText(e.target.value)}
            placeholder="Country Sourdough | Naturally leavened loaf | INR 320"
            className="dv-mono"
          />
        </label>

        <label className="dv-field">
          <span>
            Pages <em>comma-separated routes</em>
          </span>
          <input value={pagesText} onChange={(e) => setPagesText(e.target.value)} className="dv-mono" />
        </label>

        <label className="dv-field">
          <span>
            Brand colours <em>comma-separated hex</em>
          </span>
          <div className="dv-colours">
            <input value={colorsText} onChange={(e) => setColorsText(e.target.value)} className="dv-mono" />
            {swatches.length > 0 && (
              <span className="dv-swatches" aria-hidden="true">
                {swatches.map((c, i) => (
                  <i key={`${c}-${i}`} style={{ background: c }} />
                ))}
              </span>
            )}
          </div>
        </label>

        <fieldset className="dv-modes">
          <legend>Execution mode</legend>
          <label>
            <input type="radio" name="mode" value="simulation" checked={mode === 'simulation'} onChange={() => setMode('simulation')} />
            <span>
              <strong>Simulation</strong>
              Deterministic mocked LLM, real Docker and Playwright
            </span>
          </label>
          <label>
            <input type="radio" name="mode" value="live" checked={mode === 'live'} onChange={() => setMode('live')} />
            <span>
              <strong>Live</strong>
              OpenRouter models, needs <code>OPENROUTER_API_KEY</code>
            </span>
          </label>
        </fieldset>

        {error && (
          <div role="alert" className="dv-callout" data-tone="bad">
            {error}
          </div>
        )}

        <button type="submit" disabled={submitting} className="dv-btn dv-btn--primary dv-btn--block">
          {submitting ? 'Starting generation…' : 'Generate website'}
        </button>
      </form>
    </Panel>
  );
}
