import type { UrgencyLevel, VerificationStatus } from '../schemas.js';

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
