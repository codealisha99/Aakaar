'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

interface Props {
  apiUrl: string;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid #353a80',
  background: '#13163f',
  color: '#f2f2f9',
  fontSize: 14,
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 13,
  fontWeight: 600,
  marginBottom: 6,
  color: '#d4d5ec',
};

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

  return (
    <section
      style={{
        background: '#1b1e4f',
        border: '1px solid #2e3275',
        borderRadius: 12,
        padding: 24,
        marginBottom: 24,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <h2 style={{ fontSize: 18, margin: 0 }}>Generate a Website</h2>
        <button
          type="button"
          onClick={loadMorrowPreset}
          style={{
            padding: '6px 12px',
            borderRadius: 6,
            border: '1px solid #3a3f86',
            background: '#262a66',
            color: '#f7b32b',
            cursor: 'pointer',
            fontSize: 13,
          }}
        >
          Load Morrow &amp; Crumb Fixture
        </button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div>
            <label htmlFor="business-name" style={labelStyle}>Business Name</label>
            <input
              id="business-name"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="e.g. Morrow & Crumb"
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="industry" style={labelStyle}>Industry / Category</label>
            <input
              id="industry"
              required
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="e.g. Artisan Bakery"
              style={inputStyle}
            />
          </div>
        </div>

        <div>
          <label htmlFor="prompt-description" style={labelStyle}>Business Prompt &amp; Website Requirements</label>
          <textarea
            id="prompt-description"
            required
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the business, identity, pages, and experience you want to generate..."
            style={inputStyle}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div>
            <label htmlFor="target-audience" style={labelStyle}>Target Audience</label>
            <input
              id="target-audience"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder="e.g. Local customers and celebration buyers"
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="brand-tone" style={labelStyle}>Brand Tone</label>
            <input
              id="brand-tone"
              value={brandTone}
              onChange={(e) => setBrandTone(e.target.value)}
              placeholder="e.g. Warm, editorial, refined"
              style={inputStyle}
            />
          </div>
        </div>

        <div>
          <label htmlFor="products-input" style={labelStyle}>Products / Services (one per line: Name | Description | Price)</label>
          <textarea
            id="products-input"
            rows={3}
            value={productsText}
            onChange={(e) => setProductsText(e.target.value)}
            placeholder="Country Sourdough | Naturally leavened loaf | INR 320"
            style={inputStyle}
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div>
            <label htmlFor="pages-input" style={labelStyle}>Pages / Routes (comma-separated)</label>
            <input
              id="pages-input"
              value={pagesText}
              onChange={(e) => setPagesText(e.target.value)}
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="execution-mode" style={labelStyle}>Execution Mode</label>
            <select
              id="execution-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'simulation' | 'live')}
              style={inputStyle}
            >
              <option value="simulation">Simulation (Deterministic Mocked LLM + Real Docker/Playwright)</option>
              <option value="live">Live (OpenRouter LLM — requires OPENROUTER_API_KEY)</option>
            </select>
          </div>
        </div>

        {error && (
          <div role="alert" style={{ padding: 12, borderRadius: 8, background: '#450a0a', color: '#fecaca', fontSize: 13 }}>
            {error}
          </div>
        )}

        <div>
          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: '10px 20px',
              borderRadius: 8,
              border: 'none',
              background: submitting ? '#4b5094' : '#f7b32b',
              color: submitting ? '#fff' : '#1b1e4f',
              fontWeight: 600,
              fontSize: 14,
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting ? 'Starting Generation...' : 'Generate Website'}
          </button>
        </div>
      </form>
    </section>
  );
}
