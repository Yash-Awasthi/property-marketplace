/**
 * The words of the rule against unfair conditions, in English, Hindi and Hindi in Latin letters.
 * Each entry is a regular expression for whole words, in small letters.
 */

/** A word from a group counts only when the same part of a sentence also sets a condition. */
export const CONDITIONS = [
  "only|strictly|prefer\\w*|must|wants?|wanted|required|no|not|allowed|excuse|avoid|sorry|need ?n[o']t|first choice",
  "sirf|keval|kewal|hi|na|nahi|nahin|mat|maaf|mana|chahiye|denge|dete|deta|milega|milegi|ke liye",
  "सिर्फ|केवल|मात्र|ही|न|ना|नहीं|नही|मत|मना|वर्जित|प्राथमिकता|चाहिए|देंगे|देते|मिलेगा|मिलेगी|के लिए",
];

/** After a group word these make it the name of a place, as in "Hindu temple" or "सिंधी कॉलोनी". */
export const PLACES = [
  "temple|mandir|masjid|mosque|church|gurudwara|gurdwara|math|ashram|bhavan|bhawan|dharamshala|trust",
  "colony|para|paara|chowk|road|lane|gali|street|marg|nagar|vihar|bagh|ward|mohalla|compound|square",
  "store|stores|shop|shops|dhaba|sweets|bakery|restaurant|hotel|mess|market|bazaar|bazar|mandi|bank|hospital|clinic|school|college|hostel|hall|regiment",
  "मंदिर|मस्जिद|चर्च|गुरुद्वारा|आश्रम|भवन|धर्मशाला|ट्रस्ट",
  "कॉलोनी|पारा|चौक|रोड|सड़क|गली|मार्ग|नगर|विहार|बाग|वार्ड|मोहल्ला",
  "स्टोर|दुकान|ढाबा|भोजनालय|रेस्टोरेंट|होटल|मार्केट|बाज़ार|मंडी|बैंक|अस्पताल|स्कूल|कॉलेज|छात्रावास",
];

export const CASTE = [
  "brahm[ia]ns?|kshatriyas?|rajputs?|thakurs?|vaishyas?|bani[ay]as?|ag[a]?r[a]?wals?|guptas?|kayasthas?",
  "yadavs?|kurmis?|sahus?|telis?|jats?|marathas?|patidars?|reddys?|satnamis?|chamars?|gonds?",
  "dalits?|harijans?|adivasis?|tribals?|sc ?/ ?st|sc|st|obc|general category|savarna",
  "(?:lower|upper|low|high|same|our|other|backward|forward) castes?|(?:neechi|nichi|oonchi|unchi|apni) ja+ti",
  "ब्राह्मण(?:ों)?|क्षत्रिय|राजपूत(?:ों)?|ठाकुर(?:ों)?|वैश्य|बनिया|अग्रवाल|गुप्ता|कायस्थ|यादव(?:ों)?",
  "कुर्मी|साहू|तेली|जाट|सतनामी|हरिजन(?:ों)?|दलित(?:ों)?|आदिवासी|सवर्ण|पिछड़(?:ा|ी|े)",
  "(?:नीची|ऊंची|निचली|ऊपरी|अपनी|पिछड़ी) जाति",
];

export const RELIGION = [
  "hindus?|muslims?|musalmans?|mohammedans?|christians?|isai|sikhs?|jains?|bu?ddhists?|pars[ie]s?|sanatani",
  "हिंदू|हिन्दू|हिंदुओं|मुस्लिम|मुसलमान(?:ों)?|ईसाई(?:यों)?|सिख(?:ों)?|जैन(?:ियों)?|बौद्ध|पारसी|सनातनी",
];

export const REGION = [
  "(?:north|south) indians?|north ?east(?:ern)?|biharis?|up ?wal[ae]|marathis?|bengalis?|bangalis?|gujaratis?",
  "punjabis?|sindhis?|marwaris?|madrasis?|malayalis?|keralites?|tamil(?:ians?)?|telugus?|kannadigas?|odias?|oriyas?",
  "assamese|nepalis?|kashmiris?|chhattisgarhi(?:ya)?s?|outsiders?|outside (?:the )?state|out of state|other states?",
  "locals|local (?:people|log)|ba+hari",
  "उत्तर भारतीय|दक्षिण भारतीय|बिहारी|बिहारियों|यूपी वाले|मराठी|बंगाली|गुजराती|पंजाबी|सिंधी|मारवाड़ी",
  "मद्रासी|मलयाली|तमिल|ओड़िया|नेपाली|कश्मीरी|छत्तीसगढ़(?:ी|िया)|बाहरी|दूसरे राज्य|स्थानीय लोग(?:ों)?",
];

export const FOOD = [
  "(?:pure )?vegetarians?|non ?vegetarians?|veg|non ?veg|meat|eggs?|fish|beef|pork",
  "sha+ka+ha+ri|ma+nsa+ha+ri|ma+ns|machh?li|anda",
  "शाकाहारी|शाकाहारियों|मांसाहारी|मांसाहारियों|मांस|मछली|अंडा|अंडे|नॉन ?वेज|वेज",
];

export const MARITAL = [
  "bachelors?|spinsters?|married|unmarried|divorced|divorcees?|widows?|widowers?|couples?|live ?in",
  "single (?:wom[ae]n|m[ae]n|girls?|boys?|lad(?:y|ies)|persons?|male|female)s?",
  "shaa?di ?shuda|kunwar[aei]|avivahit|vivahit",
  "शादीशुदा|विवाहित|अविवाहित|कुंवार(?:ा|ी|े|ों)|तलाकशुदा|विधवा|बैचलर(?:्स)?",
];

/** A condition by itself, with no other word needed. */
export const MARITAL_PHRASES = [
  "famil(?:y|ies) only|only (?:for )?famil(?:y|ies)|(?:sirf|keval|kewal) family",
  "(?:सिर्फ|केवल) (?:परिवार|फैमिली)",
];

/** Promises that only our own checks may make. Each counts by itself. */
export const TITLE_PROMISES = [
  "100 ?(?:%|percent) ?verified|(?:clear title guaranteed|guaranteed clear title)|no disputes?|(?:government|govt) approved",
  "koi (?:vivad|jhagda) (?:nahi|nahin)|(?:sarkar|sarkari) (?:se )?(?:manjoor|manzoor|approved)|title (?:ki )?(?:pakki )?guarantee",
  "100 ?(?:%|प्रतिशत) ?(?:सत्यापित|वेरिफाइड)|टाइटल (?:की )?गारंटी|कोई विवाद (?:नहीं|नही)|विवाद ?(?:रहित|मुक्त)|सरकार (?:से|द्वारा) (?:मंजूर|स्वीकृत|अनुमोदित)",
];
