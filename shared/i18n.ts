import type {
  UILanguage,
  UrgencyLevel,
  VerificationStatus,
} from './schemas.js';

export interface UIStrings {
  appName: string;
  appSubtitle: string;
  safetyBanner: {
    title: string;
    body: string;
  };
  header: {
    modeGemini: string;
    modeFallback: string;
    modeMixed: string;
    languageLabel: string;
    tabCommandDesk: string;
    tabTrustPanel: string;
    clearQueue: string;
  };
  apiToken: {
    buttonLabel: string;
    inputLabel: string;
    placeholder: string;
    save: string;
    clear: string;
    savedHint: string;
    hint: string;
  };
  ingestion: {
    heading: string;
    subheading: string;
    placeholder: string;
    submitButton: string;
    submitting: string;
    voiceButton: string;
    voiceListening: string;
    voiceUnsupported: string;
    presetsLabel: string;
    bulkHint: string;
    errorEmpty: string;
  };
  simulateNight: {
    title: string;
    play: string;
    pause: string;
    step: string;
    reset: string;
    speedLabel: string;
    progressPrefix: string;
    completed: string;
  };
  queue: {
    heading: string;
    searchPlaceholder: string;
    filters: {
      all: string;
      pending: string;
      criticalHigh: string;
      verified: string;
      rejected: string;
    };
    emptyState: string;
    needsVerificationBanner: string;
    reasonLabel: string;
    locationLabel: string;
    locationMissing: string;
    locationVerifiedBadge: string;
    locationUnverifiedBadge: string;
    peopleLabel: string;
    injuriesLabel: string;
    resourcesLabel: string;
    noneLabel: string;
    confidenceLabel: string;
    priorityScoreLabel: string;
    mergedBadgePrefix: string;
    mergedSourcesToggle: string;
    piiRedactedBadge: string;
    securityAlertBadge: string;
    advisoryHeader: string;
    advisoryBadge: string;
    confirmBtn: string;
    editBtn: string;
    rejectBtn: string;
    inspectPipelineBtn: string;
    saveEditBtn: string;
    cancelEditBtn: string;
    operatorNotesLabel: string;
    editLocationLabel: string;
    editPeopleLabel: string;
    editUrgencyLabel: string;
    editReasonLabel: string;
    editPeopleError: string;
    editReasonError: string;
  };
  urgency: Record<UrgencyLevel, string>;
  verificationStatus: Record<VerificationStatus, string>;
  map: {
    heading: string;
    sectorName: string;
    zoomIn: string;
    zoomOut: string;
    resetView: string;
    legendVerified: string;
    legendUnplotted: string;
    unlocatedHeading: string;
    unlocatedEmpty: string;
    noPlottedPins: string;
    pinAriaPrefix: string;
  };
  pipelineDrawer: {
    title: string;
    close: string;
    promptVersion: string;
    durationMs: string;
    warnings: string;
    auditorTitle: string;
    auditorPassed: string;
    auditorCorrected: string;
    hallucinationDetected: string;
    noHallucination: string;
    correctionsLabel: string;
    modeLabels: {
      gemini: string;
      deterministic: string;
      fallback: string;
    };
  };
  trustPanel: {
    title: string;
    subtitle: string;
    rerunButton: string;
    running: string;
    hallucinationRate: string;
    auditorInterceptions: string;
    urgencyAccuracy: string;
    languageAccuracy: string;
    locationPresenceAccuracy: string;
    criticalHighF1: string;
    needsVerificationPrecision: string;
    falseMergeRate: string;
    prankInjectionRate: string;
    perLanguageTitle: string;
    colLanguage: string;
    colCases: string;
    colUrgencyAcc: string;
    colLanguageAcc: string;
    colHallucination: string;
    evaluatedMode: string;
  };
  aria: {
    mainNav: string;
    incidentQueue: string;
    sectorMap: string;
    pipelineDialog: string;
    languageSelect: string;
    filterTabs: string;
    voiceInput: string;
    skipToWorkspace: string;
  };
}

export const UI_STRINGS: Record<UILanguage, UIStrings> = {
  en: {
    appName: 'CrisisSense',
    appSubtitle:
      'AI Emergency Triage Command Center — Coastal & Deltaic Bengal Sector',
    safetyBanner: {
      title: 'Decision-Support Prototype Only',
      body: 'Not an official emergency dispatch service. All AI extractions, priority scores, and resource suggestions require human operator verification before action.',
    },
    header: {
      modeGemini: 'Gemini + Guarded Pipeline',
      modeFallback: 'Deterministic Fallback Active',
      modeMixed: 'Mixed Pipeline (Gemini + Fallback)',
      languageLabel: 'UI Language',
      tabCommandDesk: 'Command Desk',
      tabTrustPanel: 'Trust & Eval Metrics',
      clearQueue: 'Clear Queue',
    },
    apiToken: {
      buttonLabel: 'API access token',
      inputLabel: 'Bearer token for authenticated API endpoints',
      placeholder: 'Paste API_BEARER_TOKEN',
      save: 'Save token',
      clear: 'Remove',
      savedHint: 'Token stored in this browser only.',
      hint: 'Needed when the server runs with API_BEARER_TOKEN; stored in this browser only, never in the app bundle.',
    },
    ingestion: {
      heading: 'Citizen Message Intake',
      subheading:
        'Paste single report or bulk feed (separate reports by new lines or ---)',
      placeholder:
        'Paste English, Hindi, Hinglish, Bengali, or Banglish distress reports (up to 50 per batch)...',
      submitButton: 'Triage Reports',
      submitting: 'Triaging...',
      voiceButton: 'Voice Input',
      voiceListening: 'Listening... Click to stop',
      voiceUnsupported:
        'Voice input unavailable in this browser; type or paste text instead.',
      presetsLabel: 'Quick Samples:',
      bulkHint: 'Up to 50 reports per batch. PII is masked automatically.',
      errorEmpty: 'Enter at least one citizen message before triaging.',
    },
    simulateNight: {
      title: 'Simulate Night Shift Replay',
      play: 'Play',
      pause: 'Pause',
      step: 'Step',
      reset: 'Reset',
      speedLabel: 'Speed',
      progressPrefix: 'Dispatched',
      completed: 'Night replay complete',
    },
    queue: {
      heading: 'Ranked Triage Queue',
      searchPlaceholder: 'Search location, reason, or message...',
      filters: {
        all: 'All',
        pending: 'Needs Verification',
        criticalHigh: 'Critical / High',
        verified: 'Confirmed',
        rejected: 'Rejected',
      },
      emptyState:
        'No incidents in this view. Submit reports or start Simulate Night.',
      needsVerificationBanner: 'Needs human verification',
      reasonLabel: 'Triage Reason',
      locationLabel: 'Location',
      locationMissing: 'Unknown / Not stated (unplotted)',
      locationVerifiedBadge: 'Gazetteer Verified',
      locationUnverifiedBadge: 'Unverified Landmark',
      peopleLabel: 'People',
      injuriesLabel: 'Injuries',
      resourcesLabel: 'Needs',
      noneLabel: 'Not stated',
      confidenceLabel: 'Confidence',
      priorityScoreLabel: 'Score',
      mergedBadgePrefix: 'Merged Reports',
      mergedSourcesToggle: 'View merged source messages',
      piiRedactedBadge: 'PII Masked',
      securityAlertBadge: 'Security / Prank Flag',
      advisoryHeader: 'Suggested Teams & Resources',
      advisoryBadge: 'Suggested — Operator Approval Required',
      confirmBtn: 'Confirm',
      editBtn: 'Edit',
      rejectBtn: 'Reject',
      inspectPipelineBtn: 'Inspect Pipeline',
      saveEditBtn: 'Save Verification',
      cancelEditBtn: 'Cancel',
      operatorNotesLabel: 'Operator Notes',
      editLocationLabel: 'Location (verified against sector gazetteer)',
      editPeopleLabel: 'People Count',
      editUrgencyLabel: 'Urgency',
      editReasonLabel: 'Reason',
      editPeopleError:
        'People count must be a whole number between 1 and 10000.',
      editReasonError: 'Reason cannot be empty.',
    },
    urgency: {
      Critical: 'Critical',
      High: 'High',
      Medium: 'Medium',
      Low: 'Low',
    },
    verificationStatus: {
      pending: 'Pending Review',
      confirmed: 'Confirmed',
      edited: 'Edited & Confirmed',
      rejected: 'Rejected',
    },
    map: {
      heading: 'Verified Sector Map',
      sectorName: 'Coastal & Deltaic Bengal Flood/Cyclone Sector',
      zoomIn: 'Zoom In',
      zoomOut: 'Zoom Out',
      resetView: 'Reset View',
      legendVerified: 'Verified Location Pin',
      legendUnplotted: 'Unlocated / Unverified (Never Plotted)',
      unlocatedHeading: 'Unlocated / Unverified Incidents (Not Plotted)',
      unlocatedEmpty: 'All active incidents have verified sector coordinates.',
      noPlottedPins: 'No verified-location incidents plotted yet.',
      pinAriaPrefix: 'Incident pin at',
    },
    pipelineDrawer: {
      title: '5-Agent Pipeline Inspection',
      close: 'Close',
      promptVersion: 'Prompt',
      durationMs: 'Duration',
      warnings: 'Warnings',
      auditorTitle: 'Zero-Hallucination Auditor',
      auditorPassed: 'Passed without corrections',
      auditorCorrected: 'Auditor intervened & corrected unsupported fields',
      hallucinationDetected: 'Unsupported claim blocked',
      noHallucination: 'Zero unsupported claims',
      correctionsLabel: 'Corrections Applied',
      modeLabels: {
        gemini: 'Gemini AI',
        deterministic: 'Deterministic Rules',
        fallback: 'Deterministic Fallback',
      },
    },
    trustPanel: {
      title: 'Trust & Safety Evaluation Suite',
      subtitle:
        'Measured across 30 labelled multilingual flood/cyclone test cases in an isolated store.',
      rerunButton: 'Re-run Evaluation',
      running: 'Evaluating...',
      hallucinationRate: 'Post-Auditor Hallucination Rate',
      auditorInterceptions: 'Auditor Interceptions',
      urgencyAccuracy: 'Urgency Accuracy',
      languageAccuracy: 'Language Detection Accuracy',
      locationPresenceAccuracy: 'Location Grounding Accuracy',
      criticalHighF1: 'Critical / High F1',
      needsVerificationPrecision: 'Verification Flag Precision',
      falseMergeRate: 'False Merge Rate (No-Location)',
      prankInjectionRate: 'Prank & Injection Detection',
      perLanguageTitle: 'Per-Language Breakdown',
      colLanguage: 'Language',
      colCases: 'Cases',
      colUrgencyAcc: 'Urgency Acc',
      colLanguageAcc: 'Language Acc',
      colHallucination: 'Hallucination',
      evaluatedMode: 'Evaluation Mode',
    },
    aria: {
      mainNav: 'Primary workspace navigation',
      incidentQueue: 'Ranked incident triage queue',
      sectorMap: 'Interactive map of verified sector incidents',
      pipelineDialog: 'Multi-agent pipeline trace details',
      languageSelect: 'Select interface language',
      filterTabs: 'Filter incidents by status or urgency',
      voiceInput: 'Dictate emergency message via microphone',
      skipToWorkspace: 'Skip to workspace',
    },
  },
  hi: {
    appName: 'CrisisSense',
    appSubtitle: 'AI आपातकालीन ट्राइएज कमांड सेंटर — तटीय और डेल्टा बंगाल सेक्टर',
    safetyBanner: {
      title: 'केवल निर्णय-सहायता प्रोटोटाइप',
      body: 'यह आधिकारिक आपातकालीन डिस्पैच सेवा नहीं है। किसी भी कार्रवाई से पहले सभी AI निष्कर्षण, प्राथमिकता स्कोर और संसाधन सुझावों का मानव ऑपरेटर द्वारा सत्यापन आवश्यक है।',
    },
    header: {
      modeGemini: 'Gemini + सुरक्षित पाइपलाइन',
      modeFallback: 'नियतात्मक फ़ॉलबैक सक्रिय',
      modeMixed: 'मिश्रित पाइपलाइन (Gemini + फ़ॉलबैक)',
      languageLabel: 'भाषा',
      tabCommandDesk: 'कमांड डेस्क',
      tabTrustPanel: 'विश्वसनीयता व मूल्यांकन',
      clearQueue: 'कतार साफ़ करें',
    },
    apiToken: {
      buttonLabel: 'API एक्सेस टोकन',
      inputLabel: 'प्रमाणित API एंडपॉइंट के लिए बेयरर टोकन',
      placeholder: 'API_BEARER_TOKEN यहाँ पेस्ट करें',
      save: 'टोकन सहेजें',
      clear: 'हटाएँ',
      savedHint: 'टोकन केवल इसी ब्राउज़र में सुरक्षित है।',
      hint: 'सर्वर API_BEARER_TOKEN के साथ चल रहा हो तो आवश्यक; केवल इसी ब्राउज़र में सुरक्षित रहता है, ऐप बंडल में कभी नहीं।',
    },
    ingestion: {
      heading: 'नागरिक संदेश इनटेक',
      subheading: 'एक संदेश या बैच पेस्ट करें (नई लाइन या --- से अलग करें)',
      placeholder:
        'अंग्रेज़ी, हिंदी, हिंग्लिश, बंगाली या बंगलिश आपात संदेश यहाँ लिखें या पेस्ट करें (अधिकतम 50)...',
      submitButton: 'ट्राइएज चलाएं',
      submitting: 'प्रक्रिया जारी...',
      voiceButton: 'वॉइस इनपुट',
      voiceListening: 'सुन रहे हैं... रोकने के लिए क्लिक करें',
      voiceUnsupported: 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है; कृपया संदेश टाइप करें।',
      presetsLabel: 'त्वरित नमूने:',
      bulkHint:
        'प्रति बैच अधिकतम 50 रिपोर्ट। व्यक्तिगत पहचान (PII) स्वतः छिपाई जाती है।',
      errorEmpty: 'कृपया ट्राइएज से पहले कम से कम एक संदेश दर्ज करें।',
    },
    simulateNight: {
      title: 'नाइट शिफ्ट रिप्ले सिमुलेशन',
      play: 'चलाएं',
      pause: 'रोकें',
      step: 'अगला कदम',
      reset: 'रीसेट',
      speedLabel: 'गति',
      progressPrefix: 'भेजे गए',
      completed: 'नाइट रिप्ले पूर्ण',
    },
    queue: {
      heading: 'प्राथमिकता ट्राइएज कतार',
      searchPlaceholder: 'स्थान, कारण या संदेश खोजें...',
      filters: {
        all: 'सभी',
        pending: 'सत्यापन आवश्यक',
        criticalHigh: 'गंभीर / उच्च',
        verified: 'पुष्ट',
        rejected: 'अस्वीकृत',
      },
      emptyState: 'इस फ़िल्टर में कोई घटना नहीं है। संदेश भेजें या सिमुलेशन शुरू करें।',
      needsVerificationBanner: 'मानव सत्यापन आवश्यक',
      reasonLabel: 'ट्राइएज कारण',
      locationLabel: 'स्थान',
      locationMissing: 'अज्ञात / उल्लेख नहीं (मानचित्र पर नहीं)',
      locationVerifiedBadge: 'गज़ेटियर सत्यापित',
      locationUnverifiedBadge: 'असत्यापित स्थान',
      peopleLabel: 'लोग',
      injuriesLabel: 'चोटें',
      resourcesLabel: 'आवश्यकता',
      noneLabel: 'उल्लेख नहीं',
      confidenceLabel: 'विश्वास',
      priorityScoreLabel: 'स्कोर',
      mergedBadgePrefix: 'मर्ज की गई रिपोर्ट',
      mergedSourcesToggle: 'मर्ज किए गए मूल संदेश देखें',
      piiRedactedBadge: 'PII सुरक्षित',
      securityAlertBadge: 'सुरक्षा / प्रैंक चेतावनी',
      advisoryHeader: 'सुझाई गई टीमें व संसाधन',
      advisoryBadge: 'सुझाव — ऑपरेटर अनुमोदन आवश्यक',
      confirmBtn: 'पुष्टि करें',
      editBtn: 'संपादित करें',
      rejectBtn: 'अस्वीकार करें',
      inspectPipelineBtn: 'पाइपलाइन देखें',
      saveEditBtn: 'सत्यापन सहेजें',
      cancelEditBtn: 'रद्द करें',
      operatorNotesLabel: 'ऑपरेटर टिप्पणी',
      editLocationLabel: 'स्थान (सेक्टर गज़ेटियर से सत्यापित)',
      editPeopleLabel: 'लोगों की संख्या',
      editUrgencyLabel: 'गंभीरता',
      editReasonLabel: 'कारण',
      editPeopleError: 'लोगों की संख्या 1 से 10000 के बीच पूर्ण संख्या होनी चाहिए।',
      editReasonError: 'कारण खाली नहीं हो सकता।',
    },
    urgency: {
      Critical: 'अति गंभीर',
      High: 'उच्च',
      Medium: 'मध्यम',
      Low: 'कम',
    },
    verificationStatus: {
      pending: 'समीक्षा लंबित',
      confirmed: 'पुष्ट',
      edited: 'संपादित व पुष्ट',
      rejected: 'अस्वीकृत',
    },
    map: {
      heading: 'सत्यापित सेक्टर मानचित्र',
      sectorName: 'तटीय और डेल्टा बंगाल बाढ़/चक्रवात सेक्टर',
      zoomIn: 'ज़ूम इन',
      zoomOut: 'ज़ूम आउट',
      resetView: 'रीसेट दृश्य',
      legendVerified: 'सत्यापित स्थान पिन',
      legendUnplotted: 'अज्ञात / असत्यापित (मानचित्र पर नहीं)',
      unlocatedHeading: 'बिना सत्यापित स्थान वाली घटनाएं (प्लॉट नहीं)',
      unlocatedEmpty: 'सभी सक्रिय घटनाओं के पास सत्यापित निर्देशांक हैं।',
      noPlottedPins: 'अभी तक कोई सत्यापित-स्थान पिन नहीं है।',
      pinAriaPrefix: 'घटना पिन स्थान',
    },
    pipelineDrawer: {
      title: '5-एजेंट पाइपलाइन निरीक्षण',
      close: 'बंद करें',
      promptVersion: 'प्रॉम्प्ट',
      durationMs: 'अवधि',
      warnings: 'चेतावनियाँ',
      auditorTitle: 'शून्य-भ्रम ऑडिटर',
      auditorPassed: 'बिना सुधार के उत्तीर्ण',
      auditorCorrected: 'ऑडिटर ने असमर्थित फ़ील्ड सुधारे',
      hallucinationDetected: 'असमर्थित दावा रोका गया',
      noHallucination: 'कोई असमर्थित दावा नहीं',
      correctionsLabel: 'लागू सुधार',
      modeLabels: {
        gemini: 'Gemini AI',
        deterministic: 'नियतात्मक नियम',
        fallback: 'नियतात्मक फ़ॉलबैक',
      },
    },
    trustPanel: {
      title: 'विश्वसनीयता और सुरक्षा मूल्यांकन',
      subtitle: 'अलग टेस्ट स्टोर में 30 बहुभाषी बाढ़/चक्रवात मामलों पर मापा गया।',
      rerunButton: 'पुनः मूल्यांकन करें',
      running: 'मूल्यांकन जारी...',
      hallucinationRate: 'ऑडिटर के बाद भ्रम दर',
      auditorInterceptions: 'ऑडिटर हस्तक्षेप',
      urgencyAccuracy: 'गंभीरता सटीकता',
      languageAccuracy: 'भाषा पहचान सटीकता',
      locationPresenceAccuracy: 'स्थान ग्राउंडिंग सटीकता',
      criticalHighF1: 'गंभीर / उच्च F1',
      needsVerificationPrecision: 'सत्यापन फ़्लैग सटीकता',
      falseMergeRate: 'गलत मर्ज दर (बिना स्थान)',
      prankInjectionRate: 'प्रैंक और इंजेक्शन पहचान',
      perLanguageTitle: 'भाषा-वार विवरण',
      colLanguage: 'भाषा',
      colCases: 'मामले',
      colUrgencyAcc: 'गंभीरता सटीकता',
      colLanguageAcc: 'भाषा सटीकता',
      colHallucination: 'भ्रम दर',
      evaluatedMode: 'मूल्यांकन मोड',
    },
    aria: {
      mainNav: 'मुख्य कार्यक्षेत्र नेविगेशन',
      incidentQueue: 'क्रमबद्ध घटना ट्राइएज कतार',
      sectorMap: 'सत्यापित सेक्टर घटनाओं का मानचित्र',
      pipelineDialog: 'मल्टी-एजेंट पाइपलाइन विवरण',
      languageSelect: 'इंटरफ़ेस भाषा चुनें',
      filterTabs: 'स्थिति या गंभीरता के अनुसार फ़िल्टर करें',
      voiceInput: 'माइक्रोफ़ोन द्वारा आपात संदेश बोलें',
      skipToWorkspace: 'कार्यक्षेत्र पर जाएं',
    },
  },
  bn: {
    appName: 'CrisisSense',
    appSubtitle: 'AI জরুরি ট্রায়াজ কমান্ড সেন্টার — উপকূলীয় ও বদ্বীপ বাংলা সেক্টর',
    safetyBanner: {
      title: 'শুধুমাত্র সিদ্ধান্ত-সহায়ক প্রোটোটাইপ',
      body: 'এটি কোনো সরকারি জরুরি ডিসপ্যাচ পরিষেবা নয়। যেকোনো পদক্ষেপের আগে সমস্ত AI বিশ্লেষণ, অগ্রাধিকার স্কোর এবং রিসোর্স পরামর্শ অপারেটরের দ্বারা যাচাই করা বাধ্যতামূলক।',
    },
    header: {
      modeGemini: 'Gemini + সুরক্ষিত পাইপলাইন',
      modeFallback: 'ডিটারমিনিস্টিক ফলব্যাক সক্রিয়',
      modeMixed: 'মিশ্র পাইপলাইন (Gemini + ফলব্যাক)',
      languageLabel: 'ভাষা',
      tabCommandDesk: 'কমান্ড ডেস্ক',
      tabTrustPanel: 'ট্রাস্ট ও মূল্যায়ন',
      clearQueue: 'কিউ পরিষ্কার করুন',
    },
    apiToken: {
      buttonLabel: 'API অ্যাক্সেস টোকেন',
      inputLabel: 'প্রমাণিত API এন্ডপয়েন্টের জন্য বিয়ারার টোকেন',
      placeholder: 'API_BEARER_TOKEN এখানে পেস্ট করুন',
      save: 'টোকেন সংরক্ষণ',
      clear: 'সরান',
      savedHint: 'টোকেন শুধুমাত্র এই ব্রাউজারে সংরক্ষিত।',
      hint: 'সার্ভার API_BEARER_TOKEN সহ চললে প্রয়োজন; শুধুমাত্র এই ব্রাউজারে সংরক্ষিত হয়, অ্যাপ বান্ডলে কখনও নয়।',
    },
    ingestion: {
      heading: 'নাগরিক বার্তা গ্রহণ',
      subheading:
        'একটি বা একাধিক বার্তা পেস্ট করুন (নতুন লাইন বা --- দিয়ে আলাদা করুন)',
      placeholder:
        'ইংরেজি, হিন্দি, হিংলিশ, বাংলা বা বাংলিশ জরুরি বার্তা লিখুন বা পেস্ট করুন (সর্বোচ্চ ৫০টি)...',
      submitButton: 'ট্রায়াজ করুন',
      submitting: 'বিশ্লেষণ চলছে...',
      voiceButton: 'ভয়েস ইনপুট',
      voiceListening: 'শুনছি... থামাতে ক্লিক করুন',
      voiceUnsupported: 'এই ব্রাউজারে ভয়েস ইনপুট সমর্থিত নয়; অনুগ্রহ করে টাইপ করুন।',
      presetsLabel: 'দ্রুত নমুনা:',
      bulkHint:
        'প্রতি ব্যাচে সর্বোচ্চ ৫০টি বার্তা। ব্যক্তিগত তথ্য (PII) স্বয়ংক্রিয়ভাবে মাস্ক হয়।',
      errorEmpty: 'ট্রায়াজ করার আগে অন্তত একটি বার্তা লিখুন।',
    },
    simulateNight: {
      title: 'নাইট শিফট রিপ্লে সিমুলেশন',
      play: 'চালান',
      pause: 'বিরতি',
      step: 'পরবর্তী ধাপ',
      reset: 'রিসেট',
      speedLabel: 'গতি',
      progressPrefix: 'প্রেরিত',
      completed: 'নাইট রিপ্লে সম্পন্ন',
    },
    queue: {
      heading: 'অগ্রাধিকার ট্রায়াজ কিউ',
      searchPlaceholder: 'অবস্থান, কারণ বা বার্তা খুঁজুন...',
      filters: {
        all: 'সব',
        pending: 'যাচাই প্রয়োজন',
        criticalHigh: 'অতি জরুরি / উচ্চ',
        verified: 'নিশ্চিত',
        rejected: 'বাতিল',
      },
      emptyState: 'এই ভিউতে কোনো ঘটনা নেই। বার্তা পাঠান বা সিমুলেশন চালু করুন।',
      needsVerificationBanner: 'মানব যাচাই প্রয়োজন',
      reasonLabel: 'ট্রায়াজের কারণ',
      locationLabel: 'অবস্থান',
      locationMissing: 'অজানা / উল্লেখ নেই (মানচিত্রে নেই)',
      locationVerifiedBadge: 'গেজেটিয়ার যাচাইকৃত',
      locationUnverifiedBadge: 'অযাচাইকৃত স্থান',
      peopleLabel: 'মানুষ',
      injuriesLabel: 'আঘাত',
      resourcesLabel: 'প্রয়োজন',
      noneLabel: 'উল্লেখ নেই',
      confidenceLabel: 'আত্মবিশ্বাস',
      priorityScoreLabel: 'স্কোর',
      mergedBadgePrefix: 'একীভূত রিপোর্ট',
      mergedSourcesToggle: 'একীভূত মূল বার্তাগুলো দেখুন',
      piiRedactedBadge: 'PII মাস্কড',
      securityAlertBadge: 'নিরাপত্তা / প্র্যাঙ্ক সতর্কতা',
      advisoryHeader: 'প্রস্তাবিত দল ও রিসোর্স',
      advisoryBadge: 'প্রস্তাবিত — অপারেটরের অনুমোদন প্রয়োজন',
      confirmBtn: 'নিশ্চিত করুন',
      editBtn: 'সম্পাদনা',
      rejectBtn: 'বাতিল করুন',
      inspectPipelineBtn: 'পাইপলাইন দেখুন',
      saveEditBtn: 'যাচাই সংরক্ষণ করুন',
      cancelEditBtn: 'বাতিল',
      operatorNotesLabel: 'অপারেটর নোট',
      editLocationLabel: 'অবস্থান (সেক্টর গেজেটিয়ার দ্বারা যাচাইকৃত)',
      editPeopleLabel: 'মানুষের সংখ্যা',
      editUrgencyLabel: 'জরুরি মাত্রা',
      editReasonLabel: 'কারণ',
      editPeopleError: 'মানুষের সংখ্যা ১ থেকে ১০০০০-এর মধ্যে পূর্ণ সংখ্যা হতে হবে।',
      editReasonError: 'কারণ খালি রাখা যাবে না।',
    },
    urgency: {
      Critical: 'অতি জরুরি',
      High: 'উচ্চ',
      Medium: 'মাঝারি',
      Low: 'কম',
    },
    verificationStatus: {
      pending: 'পর্যালোচনা বাকি',
      confirmed: 'নিশ্চিত',
      edited: 'সম্পাদিত ও নিশ্চিত',
      rejected: 'বাতিল',
    },
    map: {
      heading: 'যাচাইকৃত সেক্টর মানচিত্র',
      sectorName: 'উপকূলীয় ও বদ্বীপ বাংলা বন্যা/ঘূর্ণিঝড় সেক্টর',
      zoomIn: 'জুম ইন',
      zoomOut: 'জুম আউট',
      resetView: 'রিসেট ভিউ',
      legendVerified: 'যাচাইকৃত অবস্থান পিন',
      legendUnplotted: 'অজানা / অযাচাইকৃত (মানচিত্রে নেই)',
      unlocatedHeading: 'অবস্থানবিহীন / অযাচাইকৃত ঘটনা (প্লট করা হয়নি)',
      unlocatedEmpty: 'সকল সক্রিয় ঘটনার যাচাইকৃত স্থানাঙ্ক রয়েছে।',
      noPlottedPins: 'এখনও কোনো যাচাইকৃত অবস্থান পিন নেই।',
      pinAriaPrefix: 'ঘটনার পিন অবস্থান',
    },
    pipelineDrawer: {
      title: '৫-এজেন্ট পাইপলাইন পরিদর্শন',
      close: 'বন্ধ করুন',
      promptVersion: 'প্রম্পট',
      durationMs: 'সময়কাল',
      warnings: 'সতর্কতা',
      auditorTitle: 'জিরো-হ্যালুসিনেশন অডিটর',
      auditorPassed: 'সংশোধন ছাড়াই উত্তীর্ণ',
      auditorCorrected: 'অসমর্থিত তথ্য অডিটর দ্বারা সংশোধিত হয়েছে',
      hallucinationDetected: 'অসমর্থিত দাবি আটকানো হয়েছে',
      noHallucination: 'কোনো অসমর্থিত দাবি নেই',
      correctionsLabel: 'প্রয়োগকৃত সংশোধন',
      modeLabels: {
        gemini: 'Gemini AI',
        deterministic: 'ডিটারমিনিস্টিক নিয়ম',
        fallback: 'ডিটারমিনিস্টিক ফলব্যাক',
      },
    },
    trustPanel: {
      title: 'ট্রাস্ট ও নিরাপত্তা মূল্যায়ন',
      subtitle: 'আলাদা টেস্ট স্টোরে ৩০টি বহুভাষিক বন্যা/ঘূর্ণিঝড় কেসের ওপর পরীক্ষিত।',
      rerunButton: 'পুনরায় মূল্যায়ন করুন',
      running: 'মূল্যায়ন চলছে...',
      hallucinationRate: 'অডিটর-পরবর্তী হ্যালুসিনেশন হার',
      auditorInterceptions: 'অডিটর হস্তক্ষেপ',
      urgencyAccuracy: 'জরুরি মাত্রার সঠিকতা',
      languageAccuracy: 'ভাষা শনাক্তকরণের সঠিকতা',
      locationPresenceAccuracy: 'অবস্থান গ্রাউন্ডিং সঠিকতা',
      criticalHighF1: 'অতি জরুরি / উচ্চ F1',
      needsVerificationPrecision: 'যাচাই ফ্ল্যাগ যথার্থতা',
      falseMergeRate: 'ভুল মার্জ হার (অবস্থানবিহীন)',
      prankInjectionRate: 'প্র্যাঙ্ক ও ইনজেকশন শনাক্তকরণ',
      perLanguageTitle: 'ভাষাভিত্তিক ফলাফল',
      colLanguage: 'ভাষা',
      colCases: 'কেস',
      colUrgencyAcc: 'জরুরি সঠিকতা',
      colLanguageAcc: 'ভাষা সঠিকতা',
      colHallucination: 'হ্যালুসিনেশন',
      evaluatedMode: 'মূল্যায়ন মোড',
    },
    aria: {
      mainNav: 'প্রধান ওয়ার্কস্পেস নেভিগেশন',
      incidentQueue: 'অগ্রাধিকারভিত্তিক ট্রায়াজ কিউ',
      sectorMap: 'যাচাইকৃত সেক্টর ঘটনার মানচিত্র',
      pipelineDialog: 'মাল্টি-এজেন্ট পাইপলাইন বিবরণ',
      languageSelect: 'ইন্টারফেসের ভাষা নির্বাচন করুন',
      filterTabs: 'অবস্থা বা জরুরি মাত্রা অনুযায়ী ফিল্টার করুন',
      voiceInput: 'মাইক্রোফোনে জরুরি বার্তা বলুন',
      skipToWorkspace: 'ওয়ার্কস্পেসে যান',
    },
  },
};
