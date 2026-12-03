import type { AuditCategory } from "../types";

/**
 * Centralised registry of every auditable action key.
 *
 * Adding a new audit point ⇒ add a constant here, never inline a string.
 * The string value is what ends up in `audit.action_log.action`, so keep it
 * stable: SQL queries depend on it.
 */
export const AUDIT_ACTIONS = {
	// ── Auth ────────────────────────────────────────────────
	AUTH_LOGIN: "auth.login",
	AUTH_LOGIN_FAILED: "auth.login_failed",
	AUTH_LOGOUT: "auth.logout",
	AUTH_ADMIN_MFA: "auth.admin_mfa",
	AUTH_COMPANY_LINK_REVOKED: "auth.company_link_revoked",

	// ── Declaration mutations ──────────────────────────────
	DECLARATION_CREATE: "declaration.create",
	DECLARATION_UPDATE_STEP_1: "declaration.update_step_1",
	DECLARATION_UPDATE_STEP_2: "declaration.update_step_2",
	DECLARATION_UPDATE_STEP_3: "declaration.update_step_3",
	DECLARATION_UPDATE_STEP_4: "declaration.update_step_4",
	DECLARATION_UPDATE_EMPLOYEE_CATEGORIES:
		"declaration.update_employee_categories",
	DECLARATION_SUBMIT: "declaration.submit",
	DECLARATION_SUBMIT_SECOND: "declaration.submit_second",
	DECLARATION_SAVE_COMPLIANCE_PATH: "declaration.save_compliance_path",
	DECLARATION_SUBMIT_JOINT_EVALUATION: "declaration.submit_joint_evaluation",

	// ── Declaration edit lock mutations & reads ────────────
	DECLARATION_LOCK_ACQUIRED: "declaration.lock_acquired",
	DECLARATION_LOCK_RELEASED: "declaration.lock_released",
	ADMIN_DECLARATION_RELEASE_LOCK: "admin_declaration.release_lock",
	DECLARATION_LOCK_STATE_READ: "declaration.lock_state_read",

	// ── CSE opinion mutations ──────────────────────────────
	CSE_OPINION_SAVE: "cse_opinion.save",
	CSE_OPINION_UPLOAD_FILE: "cse_opinion.upload_file",
	CSE_OPINION_DELETE_FILE: "cse_opinion.delete_file",
	CSE_OPINION_FINALIZE: "cse_opinion.finalize",
	CSE_OPINION_SET_FILE_TYPES: "cse_opinion.set_file_types",
	CSE_OPINION_VIEW: "cse_opinion.view",

	// ── Joint evaluation ───────────────────────────────────
	JOINT_EVALUATION_UPLOAD_FILE: "joint_evaluation.upload_file",
	JOINT_EVALUATION_GET_FILE: "joint_evaluation.get_file",
	JOINT_EVALUATION_TRANSMITTED_ROUND: "joint_evaluation.transmitted_round",

	FORMAL_NOTICE_JOINT_EVALUATION_UPLOAD_FILE:
		"formal_notice_joint_evaluation.upload_file",
	FORMAL_NOTICE_GET: "formal_notice.get",
	FORMAL_NOTICE_SUBMIT: "formal_notice.submit",

	// ── Company mutations ──────────────────────────────────
	COMPANY_READ_GIP_DATA: "company.read_gip_data",
	COMPANY_UPDATE_HAS_CSE: "company.update_has_cse",

	// ── Profile mutations ──────────────────────────────────
	PROFILE_UPDATE_PHONE: "profile.update_phone",
	PROFILE_UPDATE: "profile.update",

	// ── GIP MDS ────────────────────────────────────────────
	GIP_MDS_IMPORT: "gip_mds.import",
	/**
	 * Manual re-import from the back-office. Kept apart from `GIP_MDS_IMPORT`,
	 * which the daily CronJob writes: sharing the action let an operator's
	 * manual import make a dead CronJob look fresh on the supervision screen
	 * (#5197, review).
	 */
	GIP_MDS_MANUAL_IMPORT: "gip_mds.manual_import",

	// ── Admin reads ───────────────────────────────────────
	ADMIN_DECLARATIONS_SEARCH: "admin_declarations.search",
	ADMIN_DECLARATION_GET_BY_ID: "admin_declarations.get_by_id",
	ADMIN_DECLARATIONS_GET_RECAP: "admin_declarations.get_recap",
	ADMIN_SEARCH_COMPANY: "admin.search_company",

	// ── Admin declaration mutations ───────────────────────
	ADMIN_DECLARATION_CANCEL: "admin_declaration.cancel",

	// ── Admin settings mutations ──────────────────────────
	ADMIN_SETTINGS_UPSERT_DEADLINES: "admin_settings.upsert_deadlines",
	ADMIN_SETTINGS_UPDATE_COMMON_CALENDAR:
		"admin_settings.update_common_calendar",
	ADMIN_SETTINGS_UPDATE_LOCK_TIMEOUT: "admin_settings.update_lock_timeout",
	ADMIN_SETTINGS_GET_REPRESENTATION_CAMPAIGN:
		"admin_settings.get_representation_campaign",
	ADMIN_SETTINGS_UPSERT_REPRESENTATION_CAMPAIGN:
		"admin_settings.upsert_representation_campaign",

	// ── Admin stats reads ─────────────────────────────────
	ADMIN_STATS_CAMPAIGN_PROGRESSION: "admin_stats.campaign_progression",
	ADMIN_STATS_GET_CAMPAIGN_STATS: "admin_stats.get_campaign_stats",
	ADMIN_STATS_GET_STEP_DURATIONS: "admin_stats.get_step_durations",
	ADMIN_STATS_GET_STEP_DROPOFF_RATE: "admin_stats.get_step_dropoff_rate",
	ADMIN_STATS_GET_COMPLETION_FUNNEL: "admin_stats.get_completion_funnel",
	ADMIN_STATS_GET_MATOMO_FUNNEL: "admin_stats.get_matomo_funnel",
	ADMIN_STATS_GET_MATOMO_CATEGORY_MODEL:
		"admin_stats.get_matomo_category_model",
	ADMIN_STATS_GET_MATOMO_HELP_LINKS: "admin_stats.get_matomo_help_links",
	ADMIN_STATS_GET_MATOMO_DEVICE_BREAKDOWN:
		"admin_stats.get_matomo_device_breakdown",
	ADMIN_STATS_GET_CSE_STATUS_CONFIRMATIONS:
		"admin_stats.get_cse_status_confirmations",
	ADMIN_STATS_GET_USERS_PER_COMPANY: "admin_stats.get_users_per_company",

	// ── Declaration draft ─────────────────────────────────
	DRAFT_READ: "declaration_draft.read",
	DRAFT_SAVE: "declaration_draft.save",
	DRAFT_CLEAR: "declaration_draft.clear",

	// ── Representation declaration ─────────────────────────
	REPRESENTATION_GET: "representation_declaration.get",
	REPRESENTATION_GET_DECLARANT: "representation_declaration.get_declarant",
	REPRESENTATION_SAVE_DRAFT: "representation_declaration.save_draft",
	REPRESENTATION_SUBMIT: "representation_declaration.submit",
	REPRESENTATION_DECLARE_NOT_SUBJECT:
		"representation_declaration.declare_not_subject",

	// ── Sensitive reads ────────────────────────────────────
	DECLARATION_HISTORY_READ: "declaration_history.read",
	ADMIN_FILE_DOWNLOAD: "admin.file_download",
	PROFILE_READ: "profile.read",
	DECLARATION_READ_GIP_DATA: "declaration.read_gip_data",
	PDF_DECLARATION_DOWNLOAD: "pdf.declaration_download",
	PDF_REPRESENTATION_DOWNLOAD: "pdf.representation_download",
	PDF_PREFILL_DOWNLOAD: "pdf.prefill_download",
	PDF_JOINT_EVALUATION_DOWNLOAD: "pdf.joint_evaluation_download",
	PDF_CSE_OPINION_DOWNLOAD: "pdf.cse_opinion_download",
	PDF_SIZE_PROBE: "pdf.size_probe",
	USER_FILE_DOWNLOAD: "user.file_download",

	// ── Exports & external API consumers ──────────────────
	EXPORT_DOWNLOAD: "export.download",
	EXPORT_GENERATE: "export.generate",
	EXPORT_API_DECLARATIONS: "export.api_declarations",
	EXPORT_API_FILES: "export.api_files",
	EXPORT_API_REPRESENTATIONS: "export.api_representations",

	// ── Mail ───────────────────────────────────────────────
	MAIL_RECEIPT_SEND: "mail.receipt_send",
	MAIL_RECEIPT_RESEND: "mail.receipt_resend",

	// ── Notifications (queue + worker) ───────────────────
	NOTIFICATION_ENQUEUE: "notification.enqueue",
	NOTIFICATION_SEND: "notification.send",

	// ── Public searches ────────────────────────────────────
	PUBLIC_REFERENT_SEARCH: "public_referents.search",
	PUBLIC_REFERENT_VIEW: "public_referents.view",

	PUBLIC_DECLARATIONS_EXPORT: "public_declarations.export",
	PUBLIC_REPRESENTATIONS_EXPORT: "public_representations.export",

	// ── System / cron-triggered ────────────────────────────
	SYSTEM_AUDIT_CLEANUP: "system.audit_cleanup",
	SYSTEM_DECLARATION_CLEANUP: "system.declaration_cleanup",
	SYSTEM_REMINDER_LOG_CLEANUP: "system.reminder_log_cleanup",
	SYSTEM_USER_CLEANUP: "system.user_cleanup",
} as const;

export type AuditActionKey = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

/**
 * Static category mapping per action — single source of truth, used by both
 * the tRPC middleware and the route handler wrapper to attach the correct
 * category at log time without callers having to repeat themselves.
 */
export const AUDIT_ACTION_CATEGORIES: Record<AuditActionKey, AuditCategory> = {
	[AUDIT_ACTIONS.AUTH_LOGIN]: "auth",
	[AUDIT_ACTIONS.AUTH_LOGIN_FAILED]: "auth",
	[AUDIT_ACTIONS.AUTH_LOGOUT]: "auth",
	[AUDIT_ACTIONS.AUTH_ADMIN_MFA]: "auth",
	[AUDIT_ACTIONS.AUTH_COMPANY_LINK_REVOKED]: "auth",

	[AUDIT_ACTIONS.DECLARATION_CREATE]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_UPDATE_STEP_1]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_UPDATE_STEP_2]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_UPDATE_STEP_3]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_UPDATE_STEP_4]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_UPDATE_EMPLOYEE_CATEGORIES]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_SUBMIT]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_SUBMIT_SECOND]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_SAVE_COMPLIANCE_PATH]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_SUBMIT_JOINT_EVALUATION]: "mutation",

	[AUDIT_ACTIONS.DECLARATION_LOCK_ACQUIRED]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_LOCK_RELEASED]: "mutation",
	[AUDIT_ACTIONS.ADMIN_DECLARATION_RELEASE_LOCK]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_LOCK_STATE_READ]: "read_sensitive",

	[AUDIT_ACTIONS.CSE_OPINION_SAVE]: "mutation",
	[AUDIT_ACTIONS.CSE_OPINION_UPLOAD_FILE]: "mutation",
	[AUDIT_ACTIONS.CSE_OPINION_DELETE_FILE]: "mutation",
	[AUDIT_ACTIONS.CSE_OPINION_FINALIZE]: "mutation",
	[AUDIT_ACTIONS.CSE_OPINION_SET_FILE_TYPES]: "mutation",
	[AUDIT_ACTIONS.CSE_OPINION_VIEW]: "read_sensitive",

	[AUDIT_ACTIONS.JOINT_EVALUATION_UPLOAD_FILE]: "mutation",
	[AUDIT_ACTIONS.JOINT_EVALUATION_GET_FILE]: "read_sensitive",
	[AUDIT_ACTIONS.JOINT_EVALUATION_TRANSMITTED_ROUND]: "read_sensitive",

	[AUDIT_ACTIONS.FORMAL_NOTICE_JOINT_EVALUATION_UPLOAD_FILE]: "mutation",
	[AUDIT_ACTIONS.FORMAL_NOTICE_GET]: "read_sensitive",
	[AUDIT_ACTIONS.FORMAL_NOTICE_SUBMIT]: "mutation",

	[AUDIT_ACTIONS.COMPANY_READ_GIP_DATA]: "read_sensitive",
	[AUDIT_ACTIONS.COMPANY_UPDATE_HAS_CSE]: "mutation",

	[AUDIT_ACTIONS.PROFILE_UPDATE_PHONE]: "mutation",
	[AUDIT_ACTIONS.PROFILE_UPDATE]: "mutation",

	[AUDIT_ACTIONS.GIP_MDS_IMPORT]: "system",
	[AUDIT_ACTIONS.GIP_MDS_MANUAL_IMPORT]: "system",

	[AUDIT_ACTIONS.ADMIN_DECLARATIONS_SEARCH]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_DECLARATION_GET_BY_ID]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_DECLARATIONS_GET_RECAP]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_SEARCH_COMPANY]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_DECLARATION_CANCEL]: "mutation",
	[AUDIT_ACTIONS.ADMIN_SETTINGS_UPSERT_DEADLINES]: "mutation",
	[AUDIT_ACTIONS.ADMIN_SETTINGS_UPDATE_COMMON_CALENDAR]: "mutation",
	[AUDIT_ACTIONS.ADMIN_SETTINGS_UPDATE_LOCK_TIMEOUT]: "mutation",
	[AUDIT_ACTIONS.ADMIN_SETTINGS_GET_REPRESENTATION_CAMPAIGN]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_SETTINGS_UPSERT_REPRESENTATION_CAMPAIGN]: "mutation",
	[AUDIT_ACTIONS.ADMIN_STATS_CAMPAIGN_PROGRESSION]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_CAMPAIGN_STATS]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_STEP_DURATIONS]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_STEP_DROPOFF_RATE]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_COMPLETION_FUNNEL]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_MATOMO_FUNNEL]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_MATOMO_CATEGORY_MODEL]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_MATOMO_HELP_LINKS]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_MATOMO_DEVICE_BREAKDOWN]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_CSE_STATUS_CONFIRMATIONS]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_STATS_GET_USERS_PER_COMPANY]: "read_sensitive",
	[AUDIT_ACTIONS.DRAFT_READ]: "read_sensitive",
	[AUDIT_ACTIONS.DRAFT_SAVE]: "mutation",
	[AUDIT_ACTIONS.DRAFT_CLEAR]: "mutation",
	[AUDIT_ACTIONS.REPRESENTATION_GET]: "read_sensitive",
	[AUDIT_ACTIONS.REPRESENTATION_GET_DECLARANT]: "read_sensitive",
	[AUDIT_ACTIONS.REPRESENTATION_SAVE_DRAFT]: "mutation",
	[AUDIT_ACTIONS.REPRESENTATION_SUBMIT]: "mutation",
	[AUDIT_ACTIONS.REPRESENTATION_DECLARE_NOT_SUBJECT]: "mutation",
	[AUDIT_ACTIONS.DECLARATION_HISTORY_READ]: "read_sensitive",
	[AUDIT_ACTIONS.ADMIN_FILE_DOWNLOAD]: "read_sensitive",
	[AUDIT_ACTIONS.PROFILE_READ]: "read_sensitive",
	[AUDIT_ACTIONS.DECLARATION_READ_GIP_DATA]: "read_sensitive",
	[AUDIT_ACTIONS.PDF_DECLARATION_DOWNLOAD]: "read_sensitive",
	[AUDIT_ACTIONS.PDF_REPRESENTATION_DOWNLOAD]: "read_sensitive",
	[AUDIT_ACTIONS.PDF_PREFILL_DOWNLOAD]: "read_sensitive",
	[AUDIT_ACTIONS.PDF_JOINT_EVALUATION_DOWNLOAD]: "read_sensitive",
	[AUDIT_ACTIONS.PDF_CSE_OPINION_DOWNLOAD]: "read_sensitive",
	[AUDIT_ACTIONS.PDF_SIZE_PROBE]: "read_sensitive",
	[AUDIT_ACTIONS.USER_FILE_DOWNLOAD]: "read_sensitive",

	[AUDIT_ACTIONS.EXPORT_DOWNLOAD]: "export",
	[AUDIT_ACTIONS.EXPORT_GENERATE]: "export",
	[AUDIT_ACTIONS.EXPORT_API_DECLARATIONS]: "export",
	[AUDIT_ACTIONS.EXPORT_API_FILES]: "export",
	[AUDIT_ACTIONS.EXPORT_API_REPRESENTATIONS]: "export",

	[AUDIT_ACTIONS.MAIL_RECEIPT_SEND]: "mutation",
	[AUDIT_ACTIONS.MAIL_RECEIPT_RESEND]: "mutation",

	[AUDIT_ACTIONS.NOTIFICATION_ENQUEUE]: "mutation",
	[AUDIT_ACTIONS.NOTIFICATION_SEND]: "system",

	[AUDIT_ACTIONS.PUBLIC_REFERENT_SEARCH]: "public_search",
	[AUDIT_ACTIONS.PUBLIC_REFERENT_VIEW]: "public_search",

	[AUDIT_ACTIONS.PUBLIC_DECLARATIONS_EXPORT]: "export",
	[AUDIT_ACTIONS.PUBLIC_REPRESENTATIONS_EXPORT]: "export",

	[AUDIT_ACTIONS.SYSTEM_AUDIT_CLEANUP]: "system",
	[AUDIT_ACTIONS.SYSTEM_DECLARATION_CLEANUP]: "system",
	[AUDIT_ACTIONS.SYSTEM_REMINDER_LOG_CLEANUP]: "system",
	[AUDIT_ACTIONS.SYSTEM_USER_CLEANUP]: "system",
};
