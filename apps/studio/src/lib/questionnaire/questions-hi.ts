import type { DiscoveryQuestion, DiscoveryQuestionId, Locale } from './questions';

type QuestionCopy = Partial<Pick<DiscoveryQuestion, 'section' | 'title' | 'description' | 'placeholder' | 'examples'>> & {
  options?: Record<string, { label: string; hint?: string }>;
};

/** Hindi copy for the discovery questions. Option ids and validation rules are shared with English. */
const HI: Record<DiscoveryQuestionId, QuestionCopy> = {
  q_business_identity: {
    section: 'नाम',
    title: 'सबसे पहले, आपके बिज़नेस का नाम क्या है?',
    description: 'आपके बिज़नेस का नाम और वह किस तरह का बिज़नेस है। हम इन्हें बिल्कुल वैसे ही इस्तेमाल करते हैं जैसे आप लिखते हैं — कुछ भी मनगढ़ंत नहीं।',
  },
  q_business_overview: {
    section: 'परिचय',
    title: 'अपने बिज़नेस के बारे में बताइए।',
    description: 'आप क्या करते हैं? क्या बेचते हैं? अपने शब्दों में कुछ भी बताइए — किसी ख़ास भाषा की ज़रूरत नहीं।',
    placeholder: 'जैसे: हम मैसूर में एक मोहल्ले की सॉरडो बेकरी चलाते हैं, हर सुबह ताज़ी ब्रेड, क्रोसां और सेलिब्रेशन केक बनाते हैं...',
    examples: [
      'एक पारिवारिक डेंटल क्लिनिक जो आरामदेह इलाज पर ध्यान देता है',
      'घरों और कैफ़े के लिए एक इंटीरियर डिज़ाइन स्टूडियो',
      'पूरे भारत में भेजने वाली ऑर्गेनिक मसाले और चाय की दुकान',
    ],
  },
  q_unique_value: {
    section: 'आपकी ख़ासियत',
    title: 'आपके बिज़नेस को ख़ास क्या बनाता है?',
    description: 'आपके प्रोडक्ट, सर्विस या काम करने का तरीका आपके इलाके के दूसरों से अलग कैसे है?',
    placeholder: 'जैसे: हमारी हर ब्रेड पत्थर-चक्की के आटे से 36 घंटे फ़र्मेंट होती है, और हम अपने ज़्यादातर ग्राहकों को नाम से जानते हैं...',
    examples: ['मालिक की ओर से उसी दिन मदद', 'स्थानीय सामग्री से थोड़ी-थोड़ी मात्रा में हाथ से बना', 'पहले से साफ़ कीमतें, कोई छिपा चार्ज नहीं'],
  },
  q_target_audience: {
    section: 'ग्राहक',
    title: 'आपसे आम तौर पर कौन ख़रीदता है?',
    description: 'आप जिन ग्राहकों को सबसे ज़्यादा सेवा देते हैं उन्हें चुनें, और जिन तक पहुँचना चाहते हैं उनके बारे में लिखें।',
    placeholder: 'अपने आम ग्राहकों के बारे में थोड़ा और बताइए (वैकल्पिक)...',
    options: {
      local_families: { label: 'आस-पास के परिवार और पड़ोसी' },
      working_professionals: { label: 'नौकरीपेशा लोग' },
      businesses_b2b: { label: 'दूसरे बिज़नेस (B2B)' },
      celebrations_events: { label: 'त्योहार और ख़ास मौके' },
      tourists_visitors: { label: 'पर्यटक और शहर में आने वाले' },
      online_buyers: { label: 'देश भर के ऑनलाइन ख़रीदार' },
    },
  },
  q_website_goals: {
    section: 'वेबसाइट का लक्ष्य',
    title: 'लोग आपकी वेबसाइट पर आकर क्या करें?',
    description: 'आपके बिज़नेस के लिए सबसे ज़रूरी एक या ज़्यादा काम चुनें।',
    placeholder: 'कोई और लक्ष्य? (वैकल्पिक)',
    options: {
      contact_message: { label: 'हमसे संपर्क करें या मैसेज भेजें', hint: 'इन्क्वायरी फ़ॉर्म, WhatsApp या फ़ोन' },
      book_appointment: { label: 'अपॉइंटमेंट या टेबल बुक करें', hint: 'समय तय करें' },
      explore_services: { label: 'हमारी सर्विस और कीमतें देखें', hint: 'साफ़ मेन्यू या पैकेज' },
      purchase_products: { label: 'प्रोडक्ट ऑर्डर या ख़रीदें', hint: 'कैटलॉग देखें और ख़रीदें' },
      visit_store: { label: 'हमारी दुकान या जगह पर आएँ', hint: 'रास्ता, समय और नक्शा' },
      learn_story: { label: 'हमारी कहानी पढ़ें और भरोसा करें', hint: 'पृष्ठभूमि, मूल्य और रिव्यू' },
    },
  },
  q_products_services: {
    section: 'प्रोडक्ट/सर्विस',
    title: 'अपने प्रोडक्ट या सर्विस के बारे में बताइए।',
    description: 'नीचे अपने मुख्य प्रोडक्ट, पैकेज या मेन्यू आइटम जोड़ें — या अपने शब्दों में बताइए।',
    placeholder: 'या अपने प्रोडक्ट, पैकेज और कीमतों के बारे में आसान शब्दों में बताइए...',
  },
  q_brand_story: {
    section: 'कहानी',
    title: 'अपने बिज़नेस के पीछे की कहानी बताइए।',
    description: 'यह कैसे शुरू हुआ? आपने इसे क्यों शुरू किया? आपकी कहानी से लोग काम के पीछे के इंसान से जुड़ पाते हैं।',
    placeholder: 'जैसे: हमने 2019 में घर की रसोई से दोस्तों और पड़ोसियों के लिए बेकिंग शुरू की थी, फिर अपनी पहली दुकान खोली...',
  },
  q_contact_details: {
    section: 'संपर्क',
    title: 'ग्राहक आपको कहाँ ढूँढें या कैसे संपर्क करें?',
    description: 'लोगों को आप तक पहुँचने का कम से कम एक तरीका चाहिए — फ़ोन/WhatsApp नंबर या ईमेल। यहाँ लिखी हर बात आपकी वेबसाइट पर बिल्कुल वैसे ही दिखेगी।',
  },
  q_business_materials: {
    section: 'फ़ोटो और लोगो',
    title: 'हमें अपना बिज़नेस दिखाइए।',
    description: 'कम से कम एक असली फ़ोटो या अपना लोगो अपलोड करें — आपकी वेबसाइट इन्हीं के आसपास बनेगी, स्टॉक फ़ोटो से नहीं। मेन्यू, ब्रोशर और सोशल पेज के लिंक भी मदद करते हैं।',
  },
  q_visual_style: {
    section: 'लुक और फ़ील',
    title: 'आपको कैसा लुक और एहसास पसंद है?',
    description: 'कम से कम एक ऐसा मूड चुनें जो आपके बिज़नेस जैसा लगे। चाहें तो पसंदीदा रंग या पसंद की वेबसाइटें भी बताइए।',
    placeholder: 'कोई पसंदीदा रंग, फ़ॉन्ट या एहसास बताइए (वैकल्पिक)...',
    options: {
      warm_welcoming: { label: 'गर्मजोशी भरा और स्वागत करने वाला', hint: 'नरम रंग, अपनापन' },
      clean_modern: { label: 'साफ़ और आधुनिक', hint: 'खुली जगह, साफ़, नया' },
      classic_timeless: { label: 'क्लासिक और सदाबहार', hint: 'परिष्कृत, भरोसेमंद' },
      bold_expressive: { label: 'बोल्ड और दमदार', hint: 'तेज़ कंट्रास्ट, यादगार' },
      calm_minimal: { label: 'शांत और मिनिमल', hint: 'सादा, हल्का, संयमित' },
    },
  },
  q_additional_notes: {
    section: 'आख़िरी बातें',
    title: 'क्या कुछ और है जो हमें जानना चाहिए?',
    description: 'कोई ख़ास अनुरोध, किन चीज़ों से बचना है, आप किन भाषाओं में सेवा देते हैं, या कुछ ऐसा जो हमने अभी तक नहीं पूछा।',
    placeholder: 'जैसे: कृपया खुलने का समय अपने से न लिखें, और मेन्यू की कीमतें मोबाइल पर आसानी से पढ़ी जा सकें...',
  },
};

export function localizeQuestion(question: DiscoveryQuestion, locale: Locale): DiscoveryQuestion {
  if (locale === 'en') return question;
  const copy = HI[question.id];
  return {
    ...question,
    ...copy,
    options: question.options?.map((opt) => ({ ...opt, ...copy.options?.[opt.id] })),
  };
}
