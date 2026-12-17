'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Locale } from './questionnaire/questions';
import type { VoiceInputState } from './questionnaire/transcription-service';

export type { Locale };

const en = {
  nav: {
    back: '← Back',
    skip: 'Skip for now',
    continue: 'Continue',
    saveReview: 'Save & review',
    reviewAnswers: 'Review answers',
    answerToContinue: 'Answer to continue',
    required: 'Required',
    optional: 'Optional',
    answeredOf: (n: number, total: number) => `${n} of ${total} answered`,
    locked: 'Answer the earlier required questions first',
    questions: 'Questions',
    progress: 'Questionnaire progress',
    complete: 'Complete',
    language: 'Language',
  },
  save: {
    keptInTab: 'Kept in this tab',
    tabError: 'Save error · kept in this tab',
    on: 'Autosave on',
    saving: 'Saving…',
    saved: 'Saved in this browser',
    error: 'Could not save · keep this tab open',
  },
  resume: {
    welcome: 'Welcome back.',
    body: 'We kept your answers — carry on where you left off.',
    startOver: 'Start over',
    confirm: 'Clear all your answers and start again?',
    dismiss: 'Dismiss',
    remoteMissing: 'That link has expired or doesn’t exist. You can start fresh here.',
  },
  share: {
    button: 'Continue on another device',
    title: 'Continue on another device',
    body: 'Open this private link on your phone or computer to pick up where you left off. Anyone with the link can see your answers, so only share it with people you trust.',
    copy: 'Copy link',
    copied: 'Copied ✓',
    share: 'Share…',
    creating: 'Creating your link…',
    error: 'We couldn’t create a link right now. Please try again.',
    close: 'Close',
    photosNote: 'Photos that are still uploading won’t be included until they finish.',
  },
  identity: {
    name: 'Business name',
    namePh: 'e.g. Morrow & Crumb',
    industry: 'What kind of business is it?',
    industryPh: 'e.g. Bakery, Dental clinic, Interior design studio',
    industryHint: 'Pick a suggestion or type your own.',
    importTitle: 'Already have a website?',
    importBody: 'Paste the link and we’ll fill in what it says — you confirm every detail.',
    importPh: 'yourbusiness.com',
    importButton: 'Fill in from my website',
    importing: 'Reading your website…',
    importFound: 'Here’s what we found. Untick anything that’s wrong:',
    importUse: 'Use selected details',
    importNone: 'We couldn’t find business details on that page. You can type them below.',
    importApplied: (n: number) => `Added ${n} detail${n === 1 ? '' : 's'} to your answers. You can change them on each question.`,
    fields: {
      businessName: 'Business name',
      description: 'About the business',
      phone: 'Phone',
      email: 'Email',
      address: 'Address',
      hours: 'Opening hours',
      socialLinks: 'Social links',
    } as Record<string, string>,
  },
  text: {
    examples: 'Examples: ',
    enough: '✓ Enough detail',
    count: (have: number, min: number) => `${have} / ${min} characters`,
  },
  hints: {
    title: 'Worth adding (optional):',
    dismiss: 'Hide suggestions',
  },
  offerings: {
    item: (n: number) => `Item ${n}`,
    remove: 'Remove',
    namePh: 'Name — e.g. Country sourdough',
    pricePh: 'Price (optional)',
    descPh: 'Short description (optional)',
    add: '+ Add another',
    notesPh: 'Anything else about what you offer — packages, price ranges, seasonal items… (optional)',
  },
  contact: {
    note: 'At least one of phone or email is required.',
    phone: 'Phone or WhatsApp',
    email: 'Email',
    address: 'Address or area',
    addressPh: 'Street address, neighbourhood, or city',
    hours: 'Opening hours',
    hoursPh: 'e.g. Mon–Sat, 8am–8pm',
    hoursHint: 'Leave blank and we won’t show any hours.',
    social: 'Instagram, Maps or website',
    socialPh: '@yourbusiness or a link',
    phoneBad: 'Should have 7 to 15 digits.',
    emailBad: 'Please check the email address.',
  },
  materials: {
    drop: 'Drop your photos and logo here, or',
    browse: 'browse',
    formats: 'JPG, PNG, WebP, SVG, iPhone HEIC · menus as PDF · we resize large photos for you',
    required: 'Required',
    done: '✓ Done',
    missing: 'Add at least one photo of your business or your logo.',
    added: (images: number, others: number) =>
      `${images} photo${images === 1 ? '' : 's'} uploaded${others ? ` · ${others} other file${others === 1 ? '' : 's'}` : ''}.`,
    uploading: 'Uploading…',
    preparing: 'Preparing…',
    failed: 'Upload failed',
    retry: 'Retry',
    remove: (name: string) => `Remove ${name}`,
    makeLogo: 'Set as logo',
    isLogo: 'Logo',
    lowRes: (w: number, h: number) => `Small photo (${w}×${h}) — may look blurry on big screens.`,
    tooBig: (name: string) => `"${name}" is larger than 25 MB.`,
    empty: (name: string) => `"${name}" is empty.`,
    unsupported: (name: string) => `"${name}" isn’t a photo or PDF we can use.`,
    tooMany: (max: number) => `You can add up to ${max} files.`,
    links: 'Instagram, Google Maps, or existing website (optional)',
    linksPh: 'instagram.com/yourbusiness',
  },
  links: {
    add: 'Add',
    invalid: 'That doesn’t look like a web address. Try something like instagram.com/yourshop',
    remove: (link: string) => `Remove ${link}`,
  },
  style: {
    links: 'Websites you admire (optional)',
    linksPh: 'https://a-site-you-like.com',
  },
  summary: {
    eyebrow: 'Review your answers, all in your own words',
    titleBefore: 'Here’s ',
    titleAfter: ', as you described it.',
    titleGeneric: 'Here’s your business, as you described it.',
    body: 'Nothing has been rewritten or invented. Check each answer, edit anything that isn’t right, then start your build.',
    skipped: 'Skipped — we’ll leave this out',
    notProvided: 'Not provided',
    edit: 'Edit',
    editLabel: (title: string) => `Edit: ${title}`,
    back: '← Back to last question',
    files: (images: number, others: number) =>
      `${images} photo${images === 1 ? '' : 's'}${others ? ` and ${others} other file${others === 1 ? '' : 's'}` : ''}`,
  },
  generate: {
    build: 'Build my website',
    starting: 'Starting your build…',
    stillNeeded: (missing: string) => `Still needed: ${missing}. Use Edit above to add it.`,
  },
  voice: {
    status: {
      ready: 'Speak naturally instead of typing',
      recording: 'Listening — speak in English, Hindi, or mixed speech',
      processing: 'Preparing your transcript…',
      transcription_available: 'Review or edit your transcript before adding it',
      transcription_failed: 'Voice capture could not complete',
      permission_denied: 'Microphone permission is blocked',
    } as Record<VoiceInputState, string>,
    stop: 'Stop recording',
    speak: 'Speak your answer',
    processing: 'Processing…',
    language: 'Language:',
    reviewLabel: 'Transcript (you can edit this before accepting):',
    liveLabel: 'Live transcript:',
    placeholder: 'Your spoken words will appear here…',
    accept: 'Use this transcript',
    discard: 'Discard',
  },
};

export type Dictionary = typeof en;

const hi: Dictionary = {
  nav: {
    back: '← पीछे',
    skip: 'अभी छोड़ें',
    continue: 'आगे बढ़ें',
    saveReview: 'सेव करके देखें',
    reviewAnswers: 'जवाब देखें',
    answerToContinue: 'आगे बढ़ने के लिए जवाब दें',
    required: 'ज़रूरी',
    optional: 'वैकल्पिक',
    answeredOf: (n, total) => `${total} में से ${n} जवाब दिए`,
    locked: 'पहले पिछले ज़रूरी सवालों के जवाब दें',
    questions: 'सवाल',
    progress: 'प्रश्नावली की प्रगति',
    complete: 'पूरा हुआ',
    language: 'भाषा',
  },
  save: {
    keptInTab: 'इसी टैब में रखा है',
    tabError: 'सेव नहीं हुआ · इसी टैब में रखा है',
    on: 'ऑटो-सेव चालू',
    saving: 'सेव हो रहा है…',
    saved: 'इस ब्राउज़र में सेव',
    error: 'सेव नहीं हो सका · यह टैब खुला रखें',
  },
  resume: {
    welcome: 'फिर से स्वागत है।',
    body: 'हमने आपके जवाब संभाल कर रखे हैं — जहाँ छोड़ा था वहीं से आगे बढ़ें।',
    startOver: 'नए सिरे से शुरू करें',
    confirm: 'सारे जवाब मिटाकर फिर से शुरू करें?',
    dismiss: 'बंद करें',
    remoteMissing: 'यह लिंक पुराना हो गया है या मौजूद नहीं है। आप यहाँ नए सिरे से शुरू कर सकते हैं।',
  },
  share: {
    button: 'दूसरे डिवाइस पर जारी रखें',
    title: 'दूसरे डिवाइस पर जारी रखें',
    body: 'यह निजी लिंक अपने फ़ोन या कंप्यूटर पर खोलें और वहीं से आगे बढ़ें। लिंक वाला कोई भी आपके जवाब देख सकता है, इसलिए इसे सिर्फ़ भरोसेमंद लोगों से ही शेयर करें।',
    copy: 'लिंक कॉपी करें',
    copied: 'कॉपी हो गया ✓',
    share: 'शेयर करें…',
    creating: 'आपका लिंक बन रहा है…',
    error: 'अभी लिंक नहीं बन सका। कृपया फिर से कोशिश करें।',
    close: 'बंद करें',
    photosNote: 'जो फ़ोटो अभी अपलोड हो रही हैं, वे पूरी होने के बाद ही शामिल होंगी।',
  },
  identity: {
    name: 'बिज़नेस का नाम',
    namePh: 'जैसे: मॉरो एंड क्रम्ब',
    industry: 'यह किस तरह का बिज़नेस है?',
    industryPh: 'जैसे: बेकरी, डेंटल क्लिनिक, इंटीरियर डिज़ाइन स्टूडियो',
    industryHint: 'सुझाव चुनें या ख़ुद लिखें।',
    importTitle: 'पहले से वेबसाइट है?',
    importBody: 'लिंक डालें, हम उसमें लिखी बातें भर देंगे — हर जानकारी आप ख़ुद पक्की करेंगे।',
    importPh: 'yourbusiness.com',
    importButton: 'मेरी वेबसाइट से भरें',
    importing: 'आपकी वेबसाइट पढ़ी जा रही है…',
    importFound: 'हमें यह मिला। जो ग़लत है उससे टिक हटा दें:',
    importUse: 'चुनी हुई जानकारी इस्तेमाल करें',
    importNone: 'उस पेज पर बिज़नेस की जानकारी नहीं मिली। आप नीचे ख़ुद लिख सकते हैं।',
    importApplied: (n) => `${n} जानकारी आपके जवाबों में जोड़ दी गई। आप हर सवाल पर इन्हें बदल सकते हैं।`,
    fields: {
      businessName: 'बिज़नेस का नाम',
      description: 'बिज़नेस के बारे में',
      phone: 'फ़ोन',
      email: 'ईमेल',
      address: 'पता',
      hours: 'खुलने का समय',
      socialLinks: 'सोशल लिंक',
    },
  },
  text: {
    examples: 'उदाहरण: ',
    enough: '✓ काफ़ी जानकारी',
    count: (have, min) => `${have} / ${min} अक्षर`,
  },
  hints: {
    title: 'ये भी जोड़ सकते हैं (वैकल्पिक):',
    dismiss: 'सुझाव छिपाएँ',
  },
  offerings: {
    item: (n) => `आइटम ${n}`,
    remove: 'हटाएँ',
    namePh: 'नाम — जैसे: कंट्री सॉरडो',
    pricePh: 'कीमत (वैकल्पिक)',
    descPh: 'छोटा विवरण (वैकल्पिक)',
    add: '+ और जोड़ें',
    notesPh: 'आपकी पेशकश के बारे में और कुछ — पैकेज, कीमतें, मौसमी आइटम… (वैकल्पिक)',
  },
  contact: {
    note: 'फ़ोन या ईमेल में से कम से कम एक ज़रूरी है।',
    phone: 'फ़ोन या WhatsApp',
    email: 'ईमेल',
    address: 'पता या इलाका',
    addressPh: 'गली का पता, मोहल्ला या शहर',
    hours: 'खुलने का समय',
    hoursPh: 'जैसे: सोम–शनि, सुबह 8 से रात 8',
    hoursHint: 'ख़ाली छोड़ेंगे तो हम कोई समय नहीं दिखाएँगे।',
    social: 'Instagram, Maps या वेबसाइट',
    socialPh: '@yourbusiness या कोई लिंक',
    phoneBad: '7 से 15 अंक होने चाहिए।',
    emailBad: 'कृपया ईमेल पता जाँचें।',
  },
  materials: {
    drop: 'अपनी फ़ोटो और लोगो यहाँ छोड़ें, या',
    browse: 'चुनें',
    formats: 'JPG, PNG, WebP, SVG, iPhone HEIC · मेन्यू PDF में · बड़ी फ़ोटो हम छोटी कर देते हैं',
    required: 'ज़रूरी',
    done: '✓ हो गया',
    missing: 'अपने बिज़नेस की कम से कम एक फ़ोटो या अपना लोगो जोड़ें।',
    added: (images, others) => `${images} फ़ोटो अपलोड हुई${others ? ` · ${others} दूसरी फ़ाइल` : ''}।`,
    uploading: 'अपलोड हो रहा है…',
    preparing: 'तैयार हो रहा है…',
    failed: 'अपलोड नहीं हुआ',
    retry: 'फिर से कोशिश करें',
    remove: (name) => `${name} हटाएँ`,
    makeLogo: 'लोगो बनाएँ',
    isLogo: 'लोगो',
    lowRes: (w, h) => `छोटी फ़ोटो (${w}×${h}) — बड़ी स्क्रीन पर धुंधली लग सकती है।`,
    tooBig: (name) => `"${name}" 25 MB से बड़ी है।`,
    empty: (name) => `"${name}" ख़ाली है।`,
    unsupported: (name) => `"${name}" ऐसी फ़ोटो या PDF नहीं है जिसे हम इस्तेमाल कर सकें।`,
    tooMany: (max) => `आप ज़्यादा से ज़्यादा ${max} फ़ाइलें जोड़ सकते हैं।`,
    links: 'Instagram, Google Maps या मौजूदा वेबसाइट (वैकल्पिक)',
    linksPh: 'instagram.com/yourbusiness',
  },
  links: {
    add: 'जोड़ें',
    invalid: 'यह वेब पता नहीं लग रहा। जैसे: instagram.com/yourshop',
    remove: (link) => `${link} हटाएँ`,
  },
  style: {
    links: 'पसंदीदा वेबसाइटें (वैकल्पिक)',
    linksPh: 'https://a-site-you-like.com',
  },
  summary: {
    eyebrow: 'अपने जवाब देखें, सब कुछ आपके शब्दों में',
    titleBefore: 'यह रहा ',
    titleAfter: ', जैसा आपने बताया।',
    titleGeneric: 'यह रहा आपका बिज़नेस, जैसा आपने बताया।',
    body: 'कुछ भी बदला या मनगढ़ंत नहीं किया गया है। हर जवाब जाँचें, जो ठीक नहीं है उसे बदलें, फिर वेबसाइट बनवाना शुरू करें।',
    skipped: 'छोड़ा गया — हम इसे शामिल नहीं करेंगे',
    notProvided: 'नहीं दिया गया',
    edit: 'बदलें',
    editLabel: (title) => `बदलें: ${title}`,
    back: '← पिछले सवाल पर',
    files: (images, others) => `${images} फ़ोटो${others ? ` और ${others} दूसरी फ़ाइल` : ''}`,
  },
  generate: {
    build: 'मेरी वेबसाइट बनाएँ',
    starting: 'वेबसाइट बनना शुरू हो रहा है…',
    stillNeeded: (missing) => `अभी चाहिए: ${missing}। ऊपर “बदलें” से जोड़ें।`,
  },
  voice: {
    status: {
      ready: 'लिखने की जगह आराम से बोलें',
      recording: 'सुन रहे हैं — हिंदी, अंग्रेज़ी या मिली-जुली भाषा में बोलें',
      processing: 'आपका ट्रांसक्रिप्ट तैयार हो रहा है…',
      transcription_available: 'जोड़ने से पहले ट्रांसक्रिप्ट देखें या बदलें',
      transcription_failed: 'आवाज़ रिकॉर्ड नहीं हो सकी',
      permission_denied: 'माइक्रोफ़ोन की अनुमति बंद है',
    },
    stop: 'रिकॉर्डिंग रोकें',
    speak: 'बोलकर जवाब दें',
    processing: 'प्रोसेस हो रहा है…',
    language: 'भाषा:',
    reviewLabel: 'ट्रांसक्रिप्ट (स्वीकार करने से पहले बदल सकते हैं):',
    liveLabel: 'लाइव ट्रांसक्रिप्ट:',
    placeholder: 'आपके बोले हुए शब्द यहाँ दिखेंगे…',
    accept: 'यह ट्रांसक्रिप्ट इस्तेमाल करें',
    discard: 'हटाएँ',
  },
};

const DICTIONARIES: Record<Locale, Dictionary> = { en, hi };
const STORAGE_KEY = 'aakaar-locale';

interface LocaleContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Dictionary;
}

const LocaleContext = createContext<LocaleContextValue>({ locale: 'en', setLocale: () => undefined, t: en });

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');

  // Read the saved choice after mount so server and client render the same first frame.
  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'hi' || saved === 'en') setLocaleState(saved);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage blocked: the choice lasts for this visit
    }
  }, []);

  const value = useMemo(() => ({ locale, setLocale, t: DICTIONARIES[locale] }), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export const useLocale = () => useContext(LocaleContext);

export function LanguageToggle() {
  const { locale, setLocale, t } = useLocale();
  return (
    <div role="group" aria-label={t.nav.language} className="inline-flex rounded-full border border-line bg-paper p-0.5">
      {(['en', 'hi'] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={locale === l}
          onClick={() => setLocale(l)}
          lang={l}
          className="rounded-full px-2.5 py-1 text-xs font-semibold text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive aria-pressed:bg-ink aria-pressed:text-ivory"
        >
          {l === 'en' ? 'EN' : 'हिं'}
        </button>
      ))}
    </div>
  );
}
