/** Texts for notices. None may contain private details, because phones show them on a locked screen. */
const TEXTS: Record<string, [english: string, hindi: string]> = {
  new_sign_in: [
    "Your account was opened on a new device. If this was not you, end that session now.",
    "आपका खाता एक नए डिवाइस पर खोला गया। अगर यह आप नहीं थे, तो वह सत्र अभी बंद करें।",
  ],
  code_guessing: [
    "Many wrong sign-in codes were typed for your account. New devices cannot sign in by code until midnight.",
    "आपके खाते के लिए कई गलत साइन-इन कोड डाले गए। आधी रात तक नए डिवाइस कोड से साइन-इन नहीं कर सकते।",
  ],
  passkey_added: [
    "A passkey was added to your account. If this was not you, remove it now.",
    "आपके खाते में एक पासकी जोड़ी गई। अगर यह आप नहीं थे, तो उसे अभी हटाएँ।",
  ],
  data_request_done: ["Your data request is complete.", "आपका डेटा अनुरोध पूरा हो गया।"],
  new_message: ["You have a new message.", "आपके लिए नया संदेश है।"],
  missed_call: ["You missed a call. Open the chat to reply.", "आपकी एक कॉल छूट गई। जवाब देने के लिए बातचीत खोलें।"],
  visit_proposed: [
    "A visit time was proposed. Accept it or suggest another.",
    "विज़िट का समय सुझाया गया है। स्वीकार करें या दूसरा समय दें।",
  ],
  visit_confirmed: ["Your visit is confirmed.", "आपकी विज़िट पक्की हो गई।"],
  visit_cancelled: ["A visit was cancelled.", "एक विज़िट रद्द हो गई।"],
  visit_completed: [
    "Your visit is marked complete. You can write a review.",
    "आपकी विज़िट पूरी मानी गई। आप समीक्षा लिख सकते हैं।",
  ],
  visit_no_show: ["A visit was marked as missed.", "एक विज़िट छूटी हुई दर्ज की गई।"],
  visit_soon: ["You have a visit in the next 3 hours.", "अगले 3 घंटे में आपकी विज़िट है।"],
  offer_live: [
    "Your offer passed every check and is now public.",
    "आपका प्रस्ताव सभी जाँचों में सही रहा और अब सबको दिख रहा है।",
  ],
  offer_hidden: ["Your offer is hidden until one check is settled.", "एक जाँच पूरी होने तक आपका प्रस्ताव छिपाया गया है।"],
  offer_removed: [
    "Your offer was removed. Open it to see why and to appeal.",
    "आपका प्रस्ताव हटाया गया। कारण देखने और अपील के लिए खोलें।",
  ],
  offer_paused: [
    "Your offer is paused. Confirm it is still available to show it again.",
    "आपका प्रस्ताव रुका हुआ है। फिर दिखाने के लिए पुष्टि करें कि यह उपलब्ध है।",
  ],
  offer_expired: [
    "Your offer has ended. You can open it again at any time.",
    "आपका प्रस्ताव समाप्त हो गया। आप इसे कभी भी फिर खोल सकते हैं।",
  ],
  confirm_available: [
    "Is your property still available? Confirm within 2 days to keep it public.",
    "क्या आपकी संपत्ति अभी उपलब्ध है? दिखाते रहने के लिए 2 दिन में पुष्टि करें।",
  ],
  check_failed: [
    "One check on your offer did not pass. Open it to see the reason.",
    "आपके प्रस्ताव की एक जाँच सही नहीं रही। कारण देखने के लिए खोलें।",
  ],
  message_released: ["Your message was checked and is delivered.", "आपका संदेश देख लिया गया और पहुँच गया है।"],
  message_kept_back: [
    "Your message was checked and stays undelivered. Contacts and deals outside the site are not passed on.",
    "आपका संदेश देखा गया और नहीं पहुँचाया जाएगा। संपर्क और साइट से बाहर के सौदे आगे नहीं भेजे जाते।",
  ],
  message_too_late: [
    "Your message was fine, but the chat had ended before we could deliver it.",
    "आपका संदेश सही था, पर हमारे पहुँचाने से पहले बातचीत बंद हो गई।",
  ],
  care_answered: ["Customer care has answered you.", "ग्राहक सेवा ने आपको जवाब दिया है।"],
  care_called: [
    "Thank you for the call. Write to us if anything is still open.",
    "कॉल के लिए धन्यवाद। कुछ बाकी हो तो हमें लिखें।",
  ],
  care_missed: [
    "We called and could not reach you. Ask for another time when it suits you.",
    "हमने कॉल की, पर बात नहीं हो पाई। अपने समय के हिसाब से फिर समय चुनें।",
  ],
  capture_asked: [
    "We need new photos made at your property. Open your offer to get the link.",
    "हमें आपकी संपत्ति पर खींची गई नई फ़ोटो चाहिए। लिंक पाने के लिए अपना प्रस्ताव खोलें।",
  ],
  live_check_asked: [
    "We need to see your land in a video call or a visit. Open your offer to choose a time.",
    "हमें आपकी ज़मीन वीडियो कॉल या विज़िट में देखनी है। समय चुनने के लिए अपना प्रस्ताव खोलें।",
  ],
  file_refused: [
    "One of your files was not accepted. Open the offer to see why.",
    "आपकी एक फ़ाइल स्वीकार नहीं हुई। कारण देखने के लिए खोलें।",
  ],
  ownership_question: [
    "Another person also says they own this property. New contact is paused while we check. Please add your papers.",
    "एक और व्यक्ति ने इस संपत्ति का मालिक होने का दावा किया है। जाँच तक नया संपर्क रोका गया है। कृपया अपने कागज़ जोड़ें।",
  ],
  deal_question: [
    "Did you agree on a property after your visit or chat? One answer is enough.",
    "क्या विज़िट या बातचीत के बाद किसी संपत्ति पर सौदा हुआ? एक जवाब काफ़ी है।",
  ],
  deal_confirmed: ["The buyer confirmed your deal.", "खरीदार ने आपके सौदे की पुष्टि की।"],
  deal_paper_passed: ["Your proof of the deal was accepted.", "सौदे का आपका सबूत स्वीकार हुआ।"],
  deal_paper_failed: ["Your proof of the deal was not accepted. See why.", "सौदे का आपका सबूत स्वीकार नहीं हुआ। कारण देखें।"],
  text_passed: ["Your new description is public.", "आपका नया विवरण अब सबको दिख रहा है।"],
  text_failed: [
    "Your new description was not accepted. The old one stays.",
    "आपका नया विवरण स्वीकार नहीं हुआ। पुराना बना रहेगा।",
  ],
  confirm_sold: [
    "Another seller says this property is sold or let. Please confirm.",
    "एक और विक्रेता कहता है कि यह संपत्ति बिक गई या किराए पर चली गई। कृपया पुष्टि करें।",
  ],
  owner_closed: [
    "The owner closed this property, so your offer closed too.",
    "मालिक ने यह संपत्ति बंद कर दी, इसलिए आपका प्रस्ताव भी बंद हो गया।",
  ],
  office_invited: [
    "An office invited you to its team. Answer in your account.",
    "एक दफ़्तर ने आपको अपनी टीम में बुलाया है। अपने खाते में जवाब दें।",
  ],
  office_joined: ["A person joined your office.", "एक व्यक्ति आपके दफ़्तर से जुड़ा।"],
  office_left: ["You no longer work in the office here.", "अब आप यहाँ उस दफ़्तर में नहीं हैं।"],
  office_handed_over: ["A listing and its chats were handed over to you.", "एक प्रस्ताव और उसकी बातचीत आपको सौंपी गई।"],
  import_done: ["Your list of properties was brought in. See the result.", "आपकी संपत्तियों की सूची आ गई। नतीजा देखें।"],
  lead_reminder: ["You wanted to be reminded of an enquiry.", "आपने एक पूछताछ की याद दिलाने को कहा था।"],
  saved_cheaper: ["The price of a property you saved went down.", "आपकी सहेजी हुई एक संपत्ति की कीमत घटी है।"],
  saved_back: ["A property you saved is available again.", "आपकी सहेजी हुई एक संपत्ति फिर उपलब्ध है।"],
  saved_added: [
    "A property you saved is now offered both for sale and for rent.",
    "आपकी सहेजी हुई एक संपत्ति अब बिक्री और किराए, दोनों के लिए उपलब्ध है।",
  ],
  place_review_hidden: [
    "Your review of a place is hidden. Open it to see why.",
    "जगह के बारे में आपकी समीक्षा छिपाई गई। कारण देखने के लिए खोलें।",
  ],
  fee_begins: [
    "Listings will need a monthly payment soon. See the prices and the first day.",
    "जल्द ही लिस्टिंग के लिए मासिक भुगतान लगेगा। कीमतें और पहला दिन देखें।",
  ],
  fee_changes: [
    "The prices of listings change soon. See the new prices and their first day.",
    "लिस्टिंग की कीमतें जल्द बदलेंगी। नई कीमतें और उनका पहला दिन देखें।",
  ],
  fee_needed: [
    "Your listing passed its checks. Pay for its place to show it.",
    "आपकी लिस्टिंग की जाँच पूरी हो गई। उसे दिखाने के लिए उसकी जगह का भुगतान करें।",
  ],
  fee_ends: ["The paid days of your listings end soon.", "आपकी लिस्टिंग के भुगतान वाले दिन जल्द पूरे होंगे।"],
  payment_received: ["Your payment arrived. The invoice is ready.", "आपका भुगतान मिल गया। बिल तैयार है।"],
  payment_failed: ["A payment did not go through. Nothing was taken.", "एक भुगतान नहीं हुआ। कोई पैसा नहीं कटा।"],
  refund_done: ["Your refund was paid.", "आपका रिफ़ंड दे दिया गया।"],
  refund_stuck: ["Staff: a refund was refused and needs a person.", "कर्मचारी: एक रिफ़ंड अस्वीकार हुआ, किसी को देखना है।"],
  payment_difference: [
    "Staff: the daily comparison of payments found a difference.",
    "कर्मचारी: भुगतान की दैनिक तुलना में अंतर मिला।",
  ],
  business_approved: [
    "Your business was approved. Its adverts can run.",
    "आपका व्यवसाय मंज़ूर हो गया। उसके विज्ञापन चल सकते हैं।",
  ],
  business_refused: ["Your business was not approved. See the reason.", "आपका व्यवसाय मंज़ूर नहीं हुआ। कारण देखें।"],
  campaign_stopped: ["Your advert was stopped. See the reason.", "आपका विज्ञापन रोका गया। कारण देखें।"],
  saved_closed: ["A property you saved is no longer available.", "आपकी सहेजी हुई एक संपत्ति अब उपलब्ध नहीं है।"],
  search_match: ["New properties match your saved search.", "आपकी सहेजी हुई खोज से मेल खाती नई संपत्तियाँ हैं।"],
  broker_request: [
    "A broker asks your permission to list your property.",
    "एक ब्रोकर आपकी संपत्ति सूची में डालने की अनुमति चाहता है।",
  ],
  broker_price: [
    "A broker wants a price beyond what you agreed to. Answer yes or no.",
    "एक ब्रोकर आपकी मानी हुई सीमा से बाहर कीमत रखना चाहता है। हाँ या ना कहें।",
  ],
  price_agreed: ["The owner agreed to your new price.", "मालिक ने आपकी नई कीमत मान ली।"],
  price_refused: [
    "The owner said no to your new price. The old one stays.",
    "मालिक ने आपकी नई कीमत नहीं मानी। पुरानी कीमत बनी रहेगी।",
  ],
  owner_agreed: ["The owner agreed to your request.", "मालिक ने आपका अनुरोध मान लिया।"],
  owner_refused: ["The owner said no to your request.", "मालिक ने आपका अनुरोध नहीं माना।"],
  owner_withdrew: [
    "The owner withdrew consent, so your offer is hidden.",
    "मालिक ने सहमति वापस ली, इसलिए आपका प्रस्ताव छिपा दिया गया।",
  ],
  verification_passed: ["A check on your account passed.", "आपके खाते की एक जाँच सही रही।"],
  verification_failed: [
    "A check on your account did not pass. Open it to see why.",
    "आपके खाते की एक जाँच सही नहीं रही। कारण देखने के लिए खोलें।",
  ],
  authority_passed: ["Your ownership papers were accepted.", "आपके स्वामित्व के कागज़ स्वीकार हुए।"],
  authority_failed: [
    "Your ownership papers were not accepted. Open the offer to see why.",
    "आपके स्वामित्व के कागज़ स्वीकार नहीं हुए। कारण देखने के लिए खोलें।",
  ],
  correction_passed: ["Your correction was made.", "आपका सुधार कर दिया गया।"],
  facts_changed: [
    "Our staff corrected the facts of a property you offer. Open it and see if they are right.",
    "हमारे कर्मचारियों ने आपकी एक संपत्ति की जानकारी ठीक की है। खोलकर देखें कि सही है या नहीं।",
  ],
  offers_joined: [
    "Two of your offers were for the same property, so one of them was closed. Open the one that stays and see if it is right.",
    "आपके दो प्रस्ताव एक ही संपत्ति के थे, इसलिए उनमें से एक बंद हो गया। जो बचा है, उसे खोलकर देखें कि सही है या नहीं।",
  ],
  property_separated: [
    "Your offer and another one described two different properties, so each has its own page now. Open yours and see if it is right.",
    "आपका और एक दूसरा प्रस्ताव दो अलग संपत्तियों के थे, इसलिए अब दोनों के अलग पेज हैं। अपना खोलकर देखें कि सही है या नहीं।",
  ],
  site_visit_passed: ["Our visit to your property went well.", "आपकी संपत्ति पर हमारा दौरा सही रहा।"],
  correction_failed: ["Your correction was not accepted.", "आपका सुधार स्वीकार नहीं हुआ।"],
  live_video_passed: ["Your live video check passed.", "आपकी लाइव वीडियो जाँच सही रही।"],
  live_video_failed: [
    "Your live video check did not pass. You can book another.",
    "आपकी लाइव वीडियो जाँच सही नहीं रही। आप फिर से समय ले सकते हैं।",
  ],
  complaint_reply: ["There is a reply to your report.", "आपकी शिकायत पर जवाब आया है।"],
  complaint_decided: ["Your report has been decided.", "आपकी शिकायत पर फ़ैसला हो गया।"],
  appeal_decided: ["Your appeal has been decided.", "आपकी अपील पर फ़ैसला हो गया।"],
  complaint_late: ["A report is close to its legal deadline.", "एक शिकायत अपनी कानूनी समय सीमा के करीब है।"],
  refund_started: [
    "We missed a promise, so your refund has started.",
    "हमारा एक वादा पूरा नहीं हुआ, इसलिए आपका पैसा लौटाना शुरू हो गया है।",
  ],
  legal_order: [
    "A court or authority gave an order about your account or listing. Write to our grievance officer to know more.",
    "किसी अदालत या प्राधिकरण ने आपके खाते या लिस्टिंग के बारे में आदेश दिया है। जानकारी के लिए हमारे शिकायत अधिकारी को लिखें।",
  ],
  duty_near: ["An order or incident is close to its legal deadline.", "एक आदेश या घटना अपनी कानूनी समय सीमा के करीब है।"],
  enquiry_first: [
    "Somebody asks about your property. Open the chat to answer.",
    "किसी ने आपकी संपत्ति के बारे में पूछा है। जवाब देने के लिए बातचीत खोलें।",
  ],
  availability_ask: [
    "Is your property still available? Confirm within 2 days, or we pause it.",
    "क्या आपकी संपत्ति अभी उपलब्ध है? 2 दिन में पुष्टि करें, नहीं तो हम उसे रोक देंगे।",
  ],
  check_ends_soon: [
    "One of your checks ends soon. Renew it so that your offers stay public.",
    "आपकी एक जाँच जल्द समाप्त होगी। प्रस्ताव दिखते रहें, इसके लिए उसे फिर कराएँ।",
  ],
  check_revoked: [
    "A passed check on your account was withdrawn. Open it to see why.",
    "आपके खाते की एक सही मानी गई जाँच वापस ली गई। कारण देखने के लिए खोलें।",
  ],
  account_restricted: [
    "Your account is restricted. Open it to see why and to appeal.",
    "आपका खाता सीमित किया गया है। कारण देखने और अपील के लिए खोलें।",
  ],
  appeal_open: [
    "A decision was made against you. You can appeal it.",
    "आपके विरुद्ध एक फ़ैसला हुआ है। आप उस पर अपील कर सकते हैं।",
  ],
  complaint_received: [
    "We received your report. Open it to see its number and the date of our answer.",
    "हमें आपकी शिकायत मिल गई। उसका नंबर और हमारे जवाब की तारीख देखने के लिए खोलें।",
  ],
  visit_say: ["Did your visit take place? Please tell us.", "क्या आपकी विज़िट हुई? कृपया हमें बताएँ।"],
  visit_disputed: [
    "You two gave different answers about a visit. Our staff will look at it.",
    "एक विज़िट के बारे में आप दोनों के जवाब अलग हैं। हमारे कर्मचारी इसे देखेंगे।",
  ],
  owner_request_ended: [
    "The owner did not answer your request in time. You can ask again.",
    "मालिक ने समय पर आपके अनुरोध का जवाब नहीं दिया। आप फिर पूछ सकते हैं।",
  ],
  state_opened: [
    "We have opened in the state you asked about. You can list there now.",
    "आपने जिस राज्य के बारे में पूछा था, वहाँ सेवा शुरू हो गई है। अब आप वहाँ सूची में डाल सकते हैं।",
  ],
  contact_changing: [
    "The contact of your account is about to change. If this was not you, stop it now.",
    "आपके खाते का संपर्क बदलने वाला है। अगर यह आप नहीं हैं, तो इसे अभी रोकें।",
  ],
  contact_changed: ["The contact of your account has changed.", "आपके खाते का संपर्क बदल गया।"],
  contact_not_told: [
    "We could not warn your old contact, so your contact was not changed. You can start the change again.",
    "हम आपके पुराने संपर्क को चेतावनी नहीं भेज सके, इसलिए आपका संपर्क नहीं बदला गया। आप बदलाव फिर शुरू कर सकते हैं।",
  ],
  deletion_started: [
    "Your account will be deleted in 7 days. Sign in before then to keep it.",
    "आपका खाता 7 दिन में मिटा दिया जाएगा। रखना हो तो उससे पहले साइन इन करें।",
  ],
  deletion_cancelled: ["Your account stays. The deletion was stopped.", "आपका खाता बना रहेगा। मिटाना रोक दिया गया।"],
  download_ready: [
    "The copy of your data is ready. Open your settings to download it.",
    "आपके डेटा की प्रति तैयार है। डाउनलोड के लिए सेटिंग खोलें।",
  ],
  video_times: [
    "Times were offered for a live check of land. Choose one.",
    "ज़मीन की लाइव जाँच के लिए समय दिए गए हैं। एक चुनें।",
  ],
  video_soon: ["The live check of your land starts soon.", "आपकी ज़मीन की लाइव जाँच जल्द शुरू होगी।"],
  property_paused: [
    "New contact about a property of yours is paused while we check something. Open the offer to see why and to appeal.",
    "जाँच के दौरान आपकी एक संपत्ति पर नया संपर्क रोका गया है। कारण देखने और अपील के लिए प्रस्ताव खोलें।",
  ],
  decision_undone: [
    "We took back a decision about something of yours. It can be seen again.",
    "हमने आपकी किसी चीज़ के बारे में लिया गया फ़ैसला वापस ले लिया है। वह फिर दिखाई दे रही है।",
  ],
  photo_hidden: [
    "One of your photos was hidden. Open the offer to see why and to appeal.",
    "आपकी एक फ़ोटो छिपाई गई। कारण देखने और अपील के लिए प्रस्ताव खोलें।",
  ],
  review_hidden: [
    "One of your reviews was hidden. Open it to see why and to appeal.",
    "आपकी एक समीक्षा छिपाई गई। कारण देखने और अपील के लिए खोलें।",
  ],
  referral_sent: ["Your request was sent to the expert.", "आपका अनुरोध विशेषज्ञ को भेज दिया गया।"],
  referral_no_answer: [
    "The expert has not answered. You can choose another one.",
    "विशेषज्ञ ने जवाब नहीं दिया। आप किसी और को चुन सकते हैं।",
  ],
  disk_low: ["Staff: the disk is nearly full. New uploads are stopped.", "कर्मचारी: डिस्क लगभग भर गई है। नए अपलोड रुके हैं।"],
  many_openings: [
    "Staff: one person opened many private chats or papers in an hour. Look at the security log.",
    "कर्मचारी: एक व्यक्ति ने एक घंटे में कई निजी बातचीत या कागज़ खोले। सुरक्षा लॉग देखें।",
  ],
  staff_warned: [
    "Staff: a colleague has several confirmed warnings about payments. An administrator decides what follows.",
    "कर्मचारी: एक सहकर्मी पर भुगतान की कई पक्की चेतावनियाँ हैं। आगे क्या हो, प्रशासक तय करेंगे।",
  ],
  work_set_aside: [
    "Staff: something failed three times and was set aside. A person has to look at it.",
    "कर्मचारी: एक काम तीन बार पूरा नहीं हुआ और अलग रख दिया गया। किसी को देखना है।",
  ],
  data_incident: ["Important: a security notice about your account.", "ज़रूरी: आपके खाते के बारे में सुरक्षा सूचना।"],
};

export function noticeText(template: string, language: string): string {
  const texts = TEXTS[template];
  if (!texts) throw new Error(`no text for the notice ${template}`);
  return texts[language === "hi" ? 1 : 0];
}
export const TEMPLATES = Object.keys(TEXTS);

/** Notices that also go out by SMS or email without asking. */
export const DIRECT: ReadonlySet<string> = new Set([
  "enquiry_first",
  "availability_ask",
  "offer_paused",
  "visit_proposed",
  "visit_confirmed",
  "visit_cancelled",
  "visit_soon",
  "legal_order",
  "complaint_received",
]);
