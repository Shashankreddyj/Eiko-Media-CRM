export const STAGES = ['New', 'Researching', 'Qualified', 'Contacted', 'Replied', 'Discovery', 'Proposal', 'Negotiation', 'Won', 'Lost', 'Nurture'];
export const OPEN_STAGES = STAGES.filter((s) => !['Won', 'Lost'].includes(s));
export const RESEARCH_STATUSES = ['Not started', 'In progress', 'Completed', 'Needs review'];
export const PRIORITIES = ['Low', 'Medium', 'High'];
export const VERIFICATION = ['verified', 'unverified', 'bounced', 'outdated'];
export const ACTIVITY_TYPES = ['email', 'call', 'linkedin', 'meeting', 'note'];
export const COMPANY_FIELDS = ['name', 'domain', 'website', 'country', 'industry', 'company_size', 'business_model', 'lead_source', 'owner_id', 'stage',
  'research_status', 'advertising_status', 'tech_stack', 'crm_used', 'qualification_score', 'priority', 'decision_maker_access', 'estimated_budget',
  'timing', 'next_action', 'next_followup_date', 'disqualification_reason', 'pipeline_value', 'notes'];
