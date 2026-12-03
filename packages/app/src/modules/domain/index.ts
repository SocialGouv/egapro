// Types

// Admin two-factor authentication — accepted levels and freshness window
export type {
	AdminAccessRefusal,
	AdminMfaFailure,
} from "./shared/adminMfa";
export {
	ADMIN_MFA_ACR_VALUES,
	ADMIN_MFA_WINDOW_SECONDS,
	isAdminMfaAcr,
	isAdminMfaFresh,
	isPublicAgent,
	PUBLIC_AGENT_ROLE,
	resolveAdminAccess,
	resolveAdminGrant,
} from "./shared/adminMfa";
// Campaign
export {
	getCurrentDate,
	getCurrentRepresentationCampaignYear,
	getCurrentYear,
	getDeclarationReferencePeriod,
	getDefaultCampaignDeadlineColumns,
	getDefaultCampaignDeadlines,
	getDefaultRepresentationCampaign,
	getPathChoiceDeadline,
	getPathChoiceRound1Deadline,
	getReferencePeriod,
	getReferenceYearFor,
	getRepresentationCampaignEndDate,
	getRepresentationCampaignStartDate,
	getWorkforceYear,
	isDeadlinePassed,
	isRepresentationCampaignOpen,
	MAX_CAMPAIGN_YEAR,
	MIN_CAMPAIGN_YEAR,
	parseCampaignYear,
	selectJointEvaluationDeadline,
	selectPathChoiceDeadline,
} from "./shared/campaign";
// Campaign alignment — temporary recette bridge mapping 2026 → 2027, delete when 2027 arrives
export {
	alignCampaignYear,
	CAMPAIGN_YEAR_ALIGNED_ON_V2,
} from "./shared/campaignAlignment";
// Campaign clock — test-only override seam behind getCurrentYear (issue #4022)
export {
	clearCampaignYearOverride,
	readCampaignYearOverride,
	writeCampaignYearOverride,
} from "./shared/campaignClock";
// Civil dates (calendar days held as UTC midnight) vs timestamps
export { civilDate } from "./shared/civilDate";
// Company identity
export {
	companyPlaceholderName,
	isCompanyIdentityUnresolved,
} from "./shared/companyIdentity";
// Company location display
export type { CompanyLocationRow } from "./shared/companyLocationDisplay";
export {
	ADDRESS_ROW_LABEL,
	companyLocationRow,
	formatInseeTitleCase,
} from "./shared/companyLocationDisplay";
// Company obligation
export {
	getObligationWorkforceMin,
	isObligatedForYear,
} from "./shared/companyObligation";
// Company size
export {
	COMPANY_SIZE_RANGES,
	classifyCompanySize,
	formatObservatoryWorkforce,
	getCompanySizeRange,
	isCseRequired,
	isObservatoryWorkforceRange,
	OBSERVATORY_WORKFORCE_RANGE_KEYS,
	OBSERVATORY_WORKFORCE_RANGES,
} from "./shared/companySize";
// Global score computation (sum of sub-scores from the EgaPro index)
export type { GlobalScoreInputs } from "./shared/computeGlobalScore";
export { computeGlobalScore } from "./shared/computeGlobalScore";
// Constants
export {
	COMPANY_SIZE_ANNUAL_MIN,
	COMPANY_SIZE_VOLUNTARY_MAX,
	DRAFT_EXPIRY_DAYS,
	EXPECTED_DECLARATION_TYPES,
	FIRST_DECLARATION_YEAR,
	GAP_ALERT_THRESHOLD,
	GAP_DISPLAY_DECIMALS,
	MAX_CSE_FILES,
	QUARTILE_COUNT,
	QUARTILE_MIN_INCREMENT,
	QUARTILE_THRESHOLD_COUNT,
	V2_FIRST_CAMPAIGN_YEAR,
} from "./shared/constants";
// CSV export field escaping
export { toCsvField } from "./shared/csv";
// Display decimals — 2, truncated toward zero, for every percentage and average shown to the user
export {
	DISPLAY_DECIMALS,
	RATIO_DECIMALS,
	truncateDecimals,
	truncateRatio,
} from "./shared/decimal";
// Declaration display context
export type {
	CseOpinionResolvedInput,
	DeclarationDisplayContext,
} from "./shared/declarationDisplay";
export {
	getDeclarationDisplayContext,
	isCseOpinionResolved,
} from "./shared/declarationDisplay";
// Declaration derived flags (compliance process, revision, indicator G)
export type {
	ComplianceProcessRequiredInput,
	ComplianceProcessRevisionRequiredInput,
	CseOpinionRequiredInput,
	CseReconciliationInput,
	CseReconciliationOutcome,
	DeclarationForFlags,
} from "./shared/declarationFlags";
export {
	isComplianceProcessRequired,
	isComplianceProcessRevisionRequired,
	isCseAnswerLocked,
	isCseOpinionRequired,
	resolveCseAnswerForYear,
	resolveCseReconciliation,
} from "./shared/declarationFlags";
// Declaration edit lock constants
export {
	computeLockTimeoutMinutes,
	DECLARATION_LOCK_CONFLICT_MESSAGE,
	DECLARATION_SUPERSEDED_MESSAGE,
	DEFAULT_LOCK_TIMEOUT_MINUTES,
	LOCK_HEARTBEAT_INTERVAL_MS,
	REPRESENTATION_LOCK_CONFLICT_MESSAGE,
} from "./shared/declarationLock";
// Declaration prerequisites
export { hasRequiredDeclarationInfo } from "./shared/declarationPrerequisites";
// Declaration process step deadline
export {
	DECLARATION_PROCESS_STEP_LABELS,
	getDeclarationProcessStepDeadline,
} from "./shared/declarationProcessStep";
// Declaration status
export type {
	CompliancePathReadOnlyReason,
	SubmissionLockTarget,
} from "./shared/declarationStatus";
export {
	applyDeclarationClosure,
	computeDeclarationStatus,
	getCompliancePathReadOnlyReason,
	getCurrentCompliancePath,
	hasSavedSecondDeclarationData,
	hasStartedSecondDeclaration,
	isCancelled,
	isCompliancePathStepApplicable,
	isComplianceProcessCompleted,
	isDeclarationSubmitted,
	isDeclarationWritingClosed,
	isDraft,
	isInComplianceProcess,
	isJointEvaluationWritable,
	isLockedBySubsequentSubmission,
	isSecondDeclarationResubmissionPending,
	isSecondDeclarationWritable,
} from "./shared/declarationStatus";
// Declaration steps labels (A–F stepper), post-submit milestones, K19 funnels
export type {
	DeclarationStepNumber,
	FunnelComplianceStepKey,
	FunnelCseStepKey,
	FunnelMainStepKey,
	FunnelRevisionStepKey,
	PostSubmitDropoffPhaseKey,
	PostSubmitMilestoneKey,
} from "./shared/declarationSteps";
export {
	DECLARATION_STEPS,
	DROPOFF_RATE_ALERT_THRESHOLD,
	DROPOFF_STAGNATION_DAYS_DEFAULT,
	DROPOFF_STAGNATION_DAYS_MAX,
	DROPOFF_STAGNATION_DAYS_MIN,
	FUNNEL_COMPLIANCE_KEY_STEPS,
	FUNNEL_CSE_KEY_STEPS,
	FUNNEL_DROP_ALERT_THRESHOLD,
	FUNNEL_MAIN_KEY_STEPS,
	FUNNEL_REVISION_KEY_STEPS,
	getDropoffPhaseLabel,
	getStepLabel,
	isDropoffRateAboveThreshold,
	POST_SUBMIT_DROPOFF_PHASES,
	POST_SUBMIT_MILESTONES,
} from "./shared/declarationSteps";
// Declaration status history (event-sourced trajectory)
export type {
	DeclarationEventType,
	DeclarationStatusEvent,
	JointEvaluationTransmissionFacts,
	LastTransmission,
	SubmissionHistoryEvent,
	SubsequentSubmissions,
	TrajectoryEntry,
	TransmissionHistoryEvent,
} from "./shared/declarationTrajectory";
export {
	deriveSubsequentSubmissions,
	findLastEvent,
	getCseOpinionCompletedAt,
	getDeclarationTrajectory,
	getDemarcheCompletedAt,
	getEventTimestamp,
	getJointEvaluationSubmittedAt,
	getLastTransmission,
	getPathChoiceAt,
	getSecondDeclarationSubmittedAt,
	getSubmittedAt,
	hasEvent,
	hasSubmittedSecondDeclaration,
	isJointEvaluationFileTransmitted,
	isLastTransmissionPathChoice,
	LAST_TRANSMISSIONS,
	SUBSEQUENT_SUBMISSION_EVENT_TYPES,
} from "./shared/declarationTrajectory";
// Démarche lifecycle — admin-facing 4-value status, its date, and the transmission events
export type {
	DemarcheLifecycleStatus,
	DemarcheStatusDateSources,
	TransmissionEventType,
} from "./shared/demarcheLifecycle";
export {
	DEMARCHE_LIFECYCLE_STATUSES,
	getDemarcheLifecycleStatus,
	getDemarcheNextStepLabel,
	getDemarcheStatusDate,
	isTransmissionEventType,
	TRANSMISSION_EVENT_TYPES,
} from "./shared/demarcheLifecycle";
export type {
	CategoryHeadcounts,
	CategoryPayBasis,
} from "./shared/employeeCategoryRemuneration";
export {
	CATEGORY_PAY_BASES,
	CATEGORY_PAY_FIELDS,
	isCategoryPayApplicable,
	isCategoryPayBasisApplicable,
	isSexRemunerationComplete,
	MIN_HEADCOUNT_REQUIRING_PAY_DATA,
	PAY_FIELDS_MEN,
	PAY_FIELDS_WOMEN,
	shouldRetainCategoryPayBasisValues,
	shouldRetainCategoryPayValues,
} from "./shared/employeeCategoryRemuneration";
// Display formatting (%, €, units)
export {
	civilLongDateParts,
	computePercentage,
	formatCivilDayMonth,
	formatCivilLongDate,
	formatCivilShortDate,
	formatCount,
	formatCurrency,
	formatCurrencyFixedTwo,
	formatDays,
	formatDecimal,
	formatElapsedDuration,
	formatFileSize,
	formatFixedPercentage,
	formatGap,
	formatGapCompact,
	formatIsoDate,
	formatLatency,
	formatLongDate,
	formatMinutes,
	formatMonthDay,
	formatOptionalIsoDate,
	formatPercentage,
	formatPointsAbs,
	formatPrecisePercentage,
	formatRatioAsPercentage,
	formatShortDate,
	formatShortDateTime,
	formatTime,
	formatTotal,
	formatWholePercentage,
	MISSING_VALUE,
	NARROW_NBSP,
	toPersistedIsoDate,
} from "./shared/format";
// Gap business rules (calculations & threshold classification)
export type { GipGapReference } from "./shared/gap";
export {
	computeGap,
	computeGapBetween,
	computeGapHighFlags,
	computeGapRatio,
	computeTotal,
	GAP_RATIO_DECIMALS,
	gapFavoredSex,
	gapLevel,
	gapMagnitude,
	gapRatioToPercent,
	hasGapsAboveThreshold,
	hasHighGap,
	resolveGap,
	resolveGapRatio,
	significantGapDirection,
	truncateGapRatio,
} from "./shared/gap";
export {
	compliancePathsForGapJustification,
	isCseJustificationOpinionRequired,
} from "./shared/gapJustification";
// GIP annual average workforce — canonical headcount for obligations & display
export {
	floorWorkforce,
	formatWorkforceEma,
	formatWorkforceForUser,
	GIP_WORKFORCE_VOLUNTARY_DISPLAY,
	getCompanySizeRangeForGip,
	getObligationWorkforce,
	parseGipWorkforce,
} from "./shared/gipWorkforce";
// Indicator G — applicability rules (workforce thresholds, triennial cycle, universal year)
export {
	getApplicableIndicators,
	INDICATOR_G_ANNUAL_MIN,
	INDICATOR_G_TRIENNIAL_BASE_YEAR,
	INDICATOR_G_TRIENNIAL_MIN,
	INDICATOR_G_UNIVERSAL_YEAR,
	isIndicatorGRequired,
	isIndicatorGRequiredForGip,
	isTriennialYear,
} from "./shared/indicatorG";
// NAF activity nomenclature
export type { NafSection } from "./shared/naf";
export {
	NAF_SECTION_CODES,
	NAF_SECTION_DIVISIONS,
	NAF_SECTIONS,
} from "./shared/naf";
// Next steps blocks (first declaration recap page, end-of-page info boxes)
export type {
	NextStepsBlock,
	NextStepsBlocksInput,
} from "./shared/nextStepsBlocks";
export { getNextStepsBlocks } from "./shared/nextStepsBlocks";
// Number parsing & normalization (French locale)
export {
	displayDecimal,
	displayInputDecimal,
	normalizeDecimalInput,
	padDecimalOnBlur,
	padDecimalToTwo,
	parseNumber,
	toNullableNumber,
	toRoundedInt,
	toStrictInt,
} from "./shared/number";
// Percentage & proportion numeric cores
export {
	percentageOf,
	proportionOf,
	ratioToPercentPoints,
} from "./shared/percentage";
// Public data release gate
export {
	getTodayInParisCivilDate,
	getTodayInParisCivilDateString,
	isYearPubliclyReleased,
} from "./shared/publicData";
// Quartile helpers
export {
	computeQuartileMin,
	isQuartileImbalanced,
	migrateLegacyThresholds,
	quartileImbalanceDirection,
} from "./shared/quartile";
// Reference period bounds (persisted civil dates, ordering)
export { isReferencePeriodOrdered } from "./shared/referencePeriod";
export type {
	CompanyLocation,
	CountyCode,
	RegionCode,
} from "./shared/regions";
// Regions & counties
export {
	COUNTIES,
	COUNTY_CODES,
	COUNTY_TO_REGION,
	getCountyCodeFromPostalCode,
	getLocationFromPostalCode,
	getRegionCodeFromCountyCode,
	REGION_CODES,
	REGIONS,
	REGIONS_TO_COUNTIES,
} from "./shared/regions";
// Registry country (tri-state: France, foreign, unknown)
export type { RegistryCountry } from "./shared/registryCountry";
export {
	FRANCE_COUNTRY,
	headOfficeCountry,
	isUnknownCountry,
	legalUnitCountry,
	UNKNOWN_COUNTRY,
} from "./shared/registryCountry";
// Representation equilibrium (art. D. 1142-19)
export type {
	ExecutivesCount,
	RepresentationComplianceVerdict,
	RepresentationDeclarationStatus,
	WorkforceHistoryEntry,
} from "./shared/representation";
export {
	computeRepresentationDeclarationStatus,
	computeRepresentationVerdict,
	deriveExecutivesNotComputableReason,
	getRepresentationCampaignYear,
	getRepresentationReferenceYear,
	getRepresentationTarget,
	getRepresentationThresholdNotice,
	isPresumedSubjectToRepresentation,
	isRepresentationDeclarationSubmitted,
	isRepresentationNotSubject,
	isRepresentationPublicationRequired,
	PUBLIC_REPRESENTATION_RECENT_CAMPAIGN_YEARS,
	REPRESENTATION_CAMPAIGN_YEAR_OFFSET,
	REPRESENTATION_OBLIGATION_FROM_CAMPAIGN_YEAR,
	REPRESENTATION_SUBJECTION_WINDOW_YEARS,
	REPRESENTATION_SUBJECTION_WORKFORCE_MIN,
	REPRESENTATION_TARGET_INITIAL,
	REPRESENTATION_TARGET_RAISED,
	REPRESENTATION_TARGET_RAISED_FROM_CAMPAIGN_YEAR,
} from "./shared/representation";
// Retention windows announced by the privacy policy (page + purge scripts)
export {
	DECLARATION_RETENTION_YEARS,
	USER_ACCOUNT_INACTIVITY_RETENTION_YEARS,
} from "./shared/retention";
// SIREN utilities
export {
	extractSiren,
	formatSiren,
	parseSiren,
	parseStrictSiren,
} from "./shared/siren";
// Submission rate helpers (admin stats router and KPI tiles)
export type { CampaignRateTileProps } from "./shared/submissionRate";
export {
	buildCampaignRateTileProps,
	computeRate,
	roundOneDecimal,
} from "./shared/submissionRate";
// Declarant MFA floor — accepted levels for every non-backoffice ProConnect sign-in
export { isUserMfaAcr, USER_MFA_ACR_VALUES } from "./shared/userMfa";
// Indicator E — variable pay proportion (beneficiaries over same-sex workforce)
export {
	formatVariablePayProportion,
	variablePayProportion,
} from "./shared/variablePay";
// Workforce sums (quartiles, categories)
export {
	computeWorkforceTotal,
	hasWorkforce,
	sumCategoryWorkforce,
	sumQuartileWorkforce,
} from "./shared/workforce";
export type {
	DeclarationCadence,
	WorkforceObligations,
} from "./shared/workforceObligations";
export {
	findDeclarationCadence,
	getWorkforceObligations,
	WORKFORCE_OBLIGATION_BRACKET_KEYS,
	WORKFORCE_OBLIGATION_BRACKETS,
} from "./shared/workforceObligations";
export type {
	CampaignDeadlines,
	CompanySize,
	CompanySizeRange,
	CompliancePathValue,
	ComplianceRound,
	DeclarationFsmStatus,
	DeclarationStatus,
	DeclarationType,
	GapDirection,
	GapJustification,
	GapLevel,
	ObservatoryWorkforceRange,
	RepresentationCampaign,
	WorkforceObligationBracket,
} from "./types";
export {
	COMPLIANCE_PATHS,
	DECLARATION_FSM_STATUSES,
	GAP_JUSTIFICATIONS,
} from "./types";
