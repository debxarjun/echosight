const TFJS_SCRIPT = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
const COCO_SCRIPT = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js';
const TESSERACT_SCRIPT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const TESSERACT_WORKER = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/worker.min.js';

const scriptPromises = new Map();
const ocrWorkers = new Map();
let detectorPromise = null;

function report(onProgress, message) {
  try {
    onProgress?.(message);
  } catch {
    // Progress updates must not stop image analysis.
  }
}

function loadGlobalScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (scriptPromises.has(src)) return scriptPromises.get(src);

  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = window.setTimeout(() => {
      script.remove();
      reject(new Error('A browser AI component timed out while loading. Check your connection and try again.'));
    }, 45000);

    script.src = src;
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timeout);
      if (window[globalName]) resolve(window[globalName]);
      else reject(new Error('A browser AI component loaded without its expected interface.'));
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error('A browser AI component could not load. Check your connection and try again.'));
    };
    document.head.append(script);
  }).catch((error) => {
    scriptPromises.delete(src);
    throw error;
  });

  scriptPromises.set(src, promise);
  return promise;
}

async function getDetector(onProgress) {
  if (!window.tf) {
    report(onProgress, 'Loading the browser vision engine…');
    await loadGlobalScript(TFJS_SCRIPT, 'tf');
  }
  if (!window.cocoSsd) {
    report(onProgress, 'Loading the object detector…');
    await loadGlobalScript(COCO_SCRIPT, 'cocoSsd');
  }

  await window.tf.ready();
  if (!detectorPromise) {
    report(onProgress, 'Downloading the on-device object model. The first setup may take a little longer…');
    detectorPromise = window.cocoSsd.load({ base: 'lite_mobilenet_v2' }).catch(() => {
      detectorPromise = null;
      throw new Error('The on-device object detector could not load. Check your connection and try again.');
    });
  }
  return detectorPromise;
}

function getOcrLanguage(language) {
  if (language === 'hi') return 'eng+hin';
  if (language === 'bn') return 'eng+ben';
  return 'eng';
}

async function getOcrWorker(language, onProgress) {
  if (!window.Tesseract) {
    report(onProgress, 'Loading the on-device text reader…');
    await loadGlobalScript(TESSERACT_SCRIPT, 'Tesseract');
  }

  const key = getOcrLanguage(language);
  if (!ocrWorkers.has(key)) {
    report(onProgress, 'Preparing the on-device text reader…');
    const workerPromise = window.Tesseract.createWorker(key, 1, {
      workerPath: TESSERACT_WORKER,
    }).catch(() => {
      ocrWorkers.delete(key);
      throw new Error('The on-device text reader could not load. Check your connection and try again.');
    });
    ocrWorkers.set(key, workerPromise);
  }
  return ocrWorkers.get(key);
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('This image could not be opened for browser analysis.'));
    image.src = dataUrl;
  });
}

function describePosition(bbox, width) {
  const center = bbox[0] + bbox[2] / 2;
  if (center < width * 0.34) return 'left';
  if (center > width * 0.66) return 'right';
  return 'center';
}

function getDetectedObjects(predictions, image) {
  const bestByClass = new Map();
  predictions
    .filter((item) => item.score >= 0.35)
    .sort((a, b) => b.score - a.score)
    .forEach((item) => {
      if (!bestByClass.has(item.class)) bestByClass.set(item.class, item);
    });

  return [...bestByClass.values()].slice(0, 6).map((item) => ({
    label: item.class,
    position: describePosition(item.bbox, image.naturalWidth || image.width),
    confidence: Math.round(item.score * 100),
  }));
}

function formatObjectList(objects) {
  return objects.map((item) => item.label + ' on the ' + item.position).join(', ');
}

function cleanOcr(text) {
  return String(text || '').replace(/[\t ]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
}

const COPY = {
  en: {
    noObjects: 'I could not confidently identify a common object. Try a closer, brighter photo.',
    objects: 'Browser vision detected',
    noText: 'I could not read clear text from this image. Try a close, straight, well-lit photo.',
    text: 'Text I could read:',
    uncertain: 'This on-device estimate can miss details. Check the image yourself when accuracy matters.',
    medicine: 'Text on the medicine package:',
    medicineNote: 'Verify medicine names and doses with a pharmacist; OCR can be wrong.',
    food: 'Text on the food package:',
    foodNote: 'Check the package for allergens and expiry dates; OCR can miss text.',
    currency: 'Possible denomination text:',
    currencyNote: 'This is an OCR guess and does not verify that a banknote is genuine.',
    fallback: 'I could not read a clear denomination. Try a close, straight photo of the note.',
  },
  hi: {
    noObjects: 'मैं इस तस्वीर में किसी सामान्य वस्तु को भरोसे से पहचान नहीं पाया। साफ़ और पास से ली गई तस्वीर आज़माएँ।',
    objects: 'ब्राउज़र विज़न ने पहचाना',
    noText: 'तस्वीर में साफ़ पाठ नहीं पढ़ पाया। पास से, सीधी और अच्छी रोशनी वाली तस्वीर आज़माएँ।',
    text: 'पढ़ा गया पाठ:',
    uncertain: 'यह डिवाइस पर बना अनुमान है और इसमें विवरण छूट सकते हैं। ज़रूरत पड़ने पर तस्वीर स्वयं जाँचें।',
    medicine: 'दवा के पैकेट पर पढ़ा गया पाठ:',
    medicineNote: 'दवा का नाम और खुराक फार्मासिस्ट से जाँचें; OCR गलत हो सकता है।',
    food: 'खाने के पैकेट पर पढ़ा गया पाठ:',
    foodNote: 'एलर्जी और समाप्ति की जानकारी पैकेट पर जाँचें; OCR पाठ छोड़ सकता है।',
    currency: 'संभावित नोट की राशि:',
    currencyNote: 'यह केवल OCR का अनुमान है; इससे नोट की असलियत की पुष्टि नहीं होती।',
    fallback: 'स्पष्ट राशि नहीं पढ़ी जा सकी। नोट की पास से और सीधी तस्वीर आज़माएँ।',
  },
  bn: {
    noObjects: 'ছবিতে কোনো সাধারণ বস্তু নিশ্চিতভাবে চিনতে পারিনি। আরও কাছ থেকে এবং ভালো আলোতে ছবি তুলুন।',
    objects: 'ব্রাউজার ভিশনে শনাক্ত হয়েছে',
    noText: 'ছবিতে স্পষ্ট লেখা পড়তে পারিনি। কাছ থেকে, সোজা করে এবং ভালো আলোতে ছবি তুলুন।',
    text: 'পড়া লেখা:',
    uncertain: 'এটি ডিভাইসে তৈরি একটি অনুমান; কিছু বিবরণ বাদ পড়তে পারে। জরুরি হলে নিজে ছবিটি যাচাই করুন।',
    medicine: 'ওষুধের প্যাকেটে পড়া লেখা:',
    medicineNote: 'ওষুধের নাম ও মাত্রা ফার্মাসিস্টের সঙ্গে যাচাই করুন; OCR ভুল হতে পারে।',
    food: 'খাবারের প্যাকেটে পড়া লেখা:',
    foodNote: 'অ্যালার্জেন ও মেয়াদ প্যাকেটে যাচাই করুন; OCR কিছু লেখা বাদ দিতে পারে।',
    currency: 'সম্ভাব্য নোটের মূল্য:',
    currencyNote: 'এটি OCR-এর অনুমান; নোটটি আসল কি না তা যাচাই করে না।',
    fallback: 'স্পষ্ট মূল্য পড়তে পারিনি। নোটের কাছ থেকে ও সোজা ছবি তুলুন।',
  },
};

function formatLocalResult({ mode, objects, text, language }) {
  const copy = COPY[language] || COPY.en;
  const objectText = formatObjectList(objects);
  const objectSummary = objectText ? copy.objects + ': ' + objectText + '.' : copy.noObjects;
  const excerpt = cleanOcr(text).slice(0, 900);

  if (mode === 'text') {
    return excerpt ? copy.text + ' ' + excerpt + '\n\n' + copy.uncertain : copy.noText;
  }

  if (mode === 'currency') {
    const prefixed = excerpt.match(/(?:₹|Rs\.?|INR)\s*[\d,]{1,10}/i)?.[0];
    const commonDenominations = excerpt.match(/\b(?:10|20|50|100|200|500|2000)\b/g);
    const amount = prefixed || (commonDenominations ? [...new Set(commonDenominations)].join(', ') : '');
    return amount
      ? copy.currency + ' ' + amount + '. ' + copy.currencyNote
      : copy.fallback;
  }

  if (mode === 'medicine' || mode === 'food') {
    const label = mode === 'medicine' ? copy.medicine : copy.food;
    const note = mode === 'medicine' ? copy.medicineNote : copy.foodNote;
    return excerpt
      ? label + ' ' + excerpt + '\n\n' + note
      : copy.noText;
  }

  return objectText ? objectSummary + '\n\n' + copy.uncertain : copy.noObjects;
}

export async function prepareLocalVision(mode = 'general', language = 'en', onProgress = () => {}) {
  if (mode === 'general') {
    await getDetector(onProgress);
  } else if (['currency', 'medicine', 'food', 'text'].includes(mode)) {
    await getOcrWorker(language, onProgress);
  }
}

export async function analyzeLocally(dataUrl, mode = 'general', language = 'en', onProgress = () => {}) {
  if (!dataUrl) throw new Error('No image was provided for local analysis.');
  const image = await loadImage(dataUrl);
  let objects = [];
  if (mode === 'general') {
    report(onProgress, 'Running the on-device visual model…');
    const detector = await getDetector(onProgress);
    const detections = await detector.detect(image, 12, 0.35);
    objects = getDetectedObjects(detections, image);
  }

  let text = '';
  if (mode === 'currency' || mode === 'medicine' || mode === 'food' || mode === 'text') {
    try {
      const worker = await getOcrWorker(language, onProgress);
      report(onProgress, 'Reading visible text on this device…');
      const result = await worker.recognize(image);
      text = result?.data?.text || '';
    } catch (error) {
      if (!objects.length) throw error;
    }
  }

  return formatLocalResult({ mode, objects, text, language });
}

export { formatLocalResult };
