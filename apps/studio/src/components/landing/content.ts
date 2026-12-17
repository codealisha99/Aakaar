import { DISCOVERY_QUESTIONS } from '../../lib/questionnaire/questions';

export const QUESTION_COUNT = DISCOVERY_QUESTIONS.length;
export const REQUIRED_COUNT = DISCOVERY_QUESTIONS.filter((q) => q.required).length;

export const STEPS = [
  {
    title: 'Talk about your business',
    body: `${QUESTION_COUNT} plain questions, one at a time, in English or हिंदी. Type or speak. Already have a website? We read it and fill in what we can.`,
  },
  {
    title: 'Show us what is real',
    body: 'Upload your logo and real photos straight from your phone, iPhone photos included. Your website is built around them, not stock imagery.',
  },
  {
    title: 'Review a finished website',
    body: 'Our agents design, build and test every page on desktop and mobile, then hand you a live preview to review.',
  },
] as const;

export const JOURNEY = [
  { title: 'Understanding the business', detail: 'Your words, offerings and photos are organised, each fact traced back to you.' },
  { title: 'Finding its identity', detail: 'Tone, positioning and customer journey, without inventing anything.' },
  { title: 'Designing its look', detail: 'Type, colour, spacing and page structure chosen for your business.' },
  { title: 'Building the pages', detail: 'Responsive pages built in an isolated workspace.' },
  { title: 'Testing everything', detail: 'Desktop and mobile layouts, links and accessibility checked automatically.' },
  { title: 'Handing you the preview', detail: 'A complete website, ready for you to review and change.' },
] as const;

export const READY = [
  { title: 'Your logo or photos', body: 'At least one real image. Shopfront, products, team or logo all work.', required: true },
  { title: 'What you sell', body: 'A few products, services or packages, with prices if you want them shown.', required: true },
  { title: 'A way to reach you', body: 'A phone or WhatsApp number, or an email. We only show what you give us.', required: true },
  { title: 'Sites you admire', body: 'A link or two helps us understand the feeling you are after.', required: false },
] as const;

export const FAQ = [
  {
    q: 'Do I need to know anything about design or technology?',
    a: 'No. You answer questions about your business the way you would explain it to a friend. Aakaar handles structure, design, code and testing.',
  },
  {
    q: 'Will Aakaar make things up about my business?',
    a: 'No. Your answers are kept in your own words. We never invent your name, prices, opening hours or contact details. Anything you skip is simply left out.',
  },
  {
    q: 'Why are some questions required?',
    a: `${REQUIRED_COUNT} of the ${QUESTION_COUNT} questions are required because a website without them would be generic or misleading: your name, what you offer, how to reach you, and at least one real photo or logo.`,
  },
  {
    q: 'Can I answer by voice?',
    a: 'Yes. Most questions have a microphone option. You review the transcript before it is added, so nothing is saved without your approval.',
  },
  {
    q: 'Can I answer in Hindi?',
    a: 'Yes. Switch to हिंदी at the top of the questions and everything works in Hindi: questions, hints and voice input. Hinglish is fine too.',
  },
  {
    q: 'I already have a website. Do I start from scratch?',
    a: 'No. Paste its link on the first question and we fill in what the page already says: name, description, phone, address, hours. You tick what is right before anything is used. Instagram usually blocks automatic reading, so add those details by hand.',
  },
  {
    q: 'Can I start on my phone and finish on my laptop?',
    a: 'Yes. Your answers are saved as you go, and “Continue on another device” gives you a private link that opens your answers anywhere, photos included.',
  },
  {
    q: 'How long does it take?',
    a: 'About six minutes for the questions. The website is then built on its own, and you can watch each stage live.',
  },
] as const;
