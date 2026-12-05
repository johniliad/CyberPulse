export interface QuestionGuidance {
  why: string;
  strong: string;
  evidence: string[];
}

// Presentation-layer guidance only. It does not alter the immutable scoring model.
export const QUESTION_GUIDANCE: Record<string, QuestionGuidance> = {
  Q01: {
    why: 'Board oversight determines whether cybersecurity receives authority, funding and accountability rather than remaining an isolated IT activity.',
    strong: 'A strong answer means the board or equivalent body approves the security programme, reviews risk and performance regularly, challenges management and ensures adequate budget, skills and escalation.',
    evidence: ['board minutes or agendas covering cyber risk', 'approved security strategy and budget', 'named executive accountability and reporting cadence'],
  },
  Q02: {
    why: 'Risk management is the mechanism that prioritizes controls according to business impact instead of applying generic security measures unevenly.',
    strong: 'A strong answer means risks are identified through a repeatable method, owners and treatments are documented, residual risk is accepted at the right level and the register is reassessed after major changes and incidents.',
    evidence: ['current risk register and methodology', 'treatment plans with owners and dates', 'periodic reassessment and management acceptance records'],
  },
  Q03: {
    why: 'Policies translate management intent into consistent rules; outdated or uncommunicated documents do not change behaviour.',
    strong: 'A strong answer means policies are complete for important control areas, approved, understandable, communicated to the right audiences and reviewed after incidents, legal changes or major organizational change.',
    evidence: ['controlled policy library', 'approval and review dates', 'communication or attestation records'],
  },
  Q04: {
    why: 'Unclear ownership causes control gaps, slow escalation and unremediated findings, especially across IT, security, operations and suppliers.',
    strong: 'A strong answer means accountable owners, delegated authorities, reporting lines, segregation of duties and deputies are documented and kept current for each important security activity.',
    evidence: ['responsibility matrix or RACI', 'role descriptions and delegations', 'escalation and reporting-line documentation'],
  },
  Q05: {
    why: 'Independent assurance challenges assumptions and detects weaknesses that internal control owners may overlook.',
    strong: 'A strong answer means audits, penetration tests or control reviews are planned according to risk, performed by competent independent parties and produce tracked remediation.',
    evidence: ['assurance plan and reports', 'penetration-test or audit scope', 'finding tracker with verified closure'],
  },
  Q06: {
    why: 'Compliance monitoring detects drift between required controls and actual practice before it becomes an incident or regulatory failure.',
    strong: 'A strong answer means obligations are mapped, compliance is checked systematically, non-conformities are recorded and corrective actions are assigned, tracked and verified.',
    evidence: ['obligation register', 'compliance review results', 'corrective-action tracker and closure evidence'],
  },
  Q07: {
    why: 'People create and access systems throughout their employment lifecycle; weak joiner, mover and leaver controls create avoidable insider and access risks.',
    strong: 'A strong answer means screening is proportionate, responsibilities are accepted at onboarding, access is adjusted when roles change, departures are timely and disciplinary processes support policy enforcement.',
    evidence: ['joiner/mover/leaver procedures', 'training or confidentiality acknowledgements', 'timely deprovisioning samples'],
  },
  Q08: {
    why: 'You cannot protect, patch or recover assets you do not know exist; incomplete inventories undermine nearly every other control.',
    strong: 'A strong answer means hardware, software, data, cloud services, owners, classification, lifecycle state and criticality are inventoried, reconciled and governed through acquisition and disposal.',
    evidence: ['asset inventory and reconciliation reports', 'classification and ownership fields', 'end-of-life and unauthorized-software handling'],
  },
  Q09: {
    why: 'Suppliers often hold data, connectivity or operational control, so their weaknesses can become your incident.',
    strong: 'A strong answer means suppliers are risk-tiered before onboarding, contracts contain security and incident obligations, assurance is proportionate and critical providers are monitored and reassessed.',
    evidence: ['supplier risk assessments', 'security clauses and exit requirements', 'assurance evidence and periodic reviews'],
  },
  Q10: {
    why: 'Compromised or excessive identities are a common route into systems; identity is now a primary security perimeter.',
    strong: 'A strong answer means identities have owners and lifecycle control, MFA protects important access, privileged access is tightly controlled, least privilege is enforced and access is reviewed regularly.',
    evidence: ['MFA coverage reports', 'privileged-access inventory and approvals', 'user access reviews and leaver samples'],
  },
  Q11: {
    why: 'Default or inconsistent configuration leaves exploitable weaknesses even when the underlying technology is sound.',
    strong: 'A strong answer means approved hardened baselines exist, are deployed consistently, deviations are controlled and configurations are monitored and periodically reviewed.',
    evidence: ['secure build standards', 'configuration compliance scans', 'approved exceptions and remediation records'],
  },
  Q12: {
    why: 'Security defects introduced during development can become systemic production vulnerabilities that are costly to correct later.',
    strong: 'A strong answer means secure requirements, protected repositories, peer review, dependency control, security testing, separated environments and controlled releases are embedded in the lifecycle.',
    evidence: ['secure development standard', 'pipeline security checks', 'dependency scanning and release approval records'],
  },
  Q13: {
    why: 'Uncontrolled change is a common cause of outages, misconfiguration and security regression.',
    strong: 'A strong answer means changes are risk assessed, approved at the right level, tested, documented, implemented with rollback thinking and reviewed after completion.',
    evidence: ['change tickets and approvals', 'test and rollback evidence', 'post-implementation review of significant changes'],
  },
  Q14: {
    why: 'Known but unremediated vulnerabilities are among the most direct paths to compromise.',
    strong: 'A strong answer means assets are scanned or assessed regularly, vulnerabilities are prioritized by exploitability and exposure, remediation deadlines are risk-based and closure is verified.',
    evidence: ['scan coverage and trend reports', 'patch/vulnerability service levels', 'remediation verification and exception records'],
  },
  Q15: {
    why: 'A control that exists only on paper may not operate reliably under real conditions.',
    strong: 'A strong answer means important controls are tested using a risk-based plan, results and coverage are measured, ineffective controls are remediated and lessons feed improvement.',
    evidence: ['control-test plan and results', 'effectiveness metrics', 'remediation actions from failed tests'],
  },
  Q16: {
    why: 'Network, email, cloud and perimeter controls reduce exposure and limit lateral movement when prevention or identity controls fail.',
    strong: 'A strong answer means segmentation is designed around critical systems, traffic filtering and protective DNS/email controls are managed, cloud security posture is monitored and key protections are tested.',
    evidence: ['network segmentation diagrams', 'firewall/rule reviews', 'cloud posture and email/web protection reports'],
  },
  Q17: {
    why: 'Endpoints and servers are frequent initial compromise points and require layered prevention, detection and response.',
    strong: 'A strong answer means managed malware/EDR protection covers important assets, unauthorized software is controlled, alerts are investigated and response actions are monitored.',
    evidence: ['endpoint coverage and health reports', 'application-control policy', 'alert triage and response examples'],
  },
  Q18: {
    why: 'Technology cannot compensate for people who are unprepared to recognize, report and respond to threats safely.',
    strong: 'A strong answer means training is role-based and recurring, exercises measure behaviour, reporting is encouraged and weak results drive targeted improvement.',
    evidence: ['completion and phishing metrics', 'role-based training materials', 'improvement actions from exercises'],
  },
  Q19: {
    why: 'Cryptography protects confidentiality and integrity only when algorithms, keys and data flows are governed deliberately.',
    strong: 'A strong answer means sensitive data is identified, approved encryption is applied in storage and transit, keys are protected and rotated and exceptions are controlled.',
    evidence: ['cryptography or key-management standard', 'TLS/configuration reports', 'key inventory and rotation evidence'],
  },
  Q20: {
    why: 'Physical access can bypass logical controls, while environmental failures can disrupt critical services.',
    strong: 'A strong answer means critical areas are identified, access is authorized and monitored, environmental protections are maintained and equipment is protected through its lifecycle.',
    evidence: ['physical access lists and logs', 'visitor and CCTV controls', 'environmental maintenance or alarm tests'],
  },
  Q21: {
    why: 'Incident response quality determines whether an event becomes a contained disruption or a prolonged crisis.',
    strong: 'A strong answer means detection, triage, containment, evidence preservation, recovery, communication and regulatory reporting are documented, exercised and improved.',
    evidence: ['incident response plan and contact tree', 'exercise or after-action reports', 'reporting decision records and timelines'],
  },
  Q22: {
    why: 'AI can introduce data leakage, model misuse, opaque decisions and new attack paths even when procured as a service.',
    strong: 'A strong answer means approved and prohibited uses are clear, data exposure is controlled, outputs are overseen, logging and transparency are addressed and vendor/model risks are assessed.',
    evidence: ['AI acceptable-use policy', 'AI use-case inventory', 'risk assessments, logging and oversight records'],
  },
  Q23: {
    why: 'OT, IoT and medical devices often have safety, availability and patching constraints requiring controls different from normal IT.',
    strong: 'A strong answer means devices are inventoried and risk assessed, networks segmented, remote access controlled, monitoring appropriate and compensating controls applied to unpatchable assets.',
    evidence: ['device inventory and network diagrams', 'remote-access approvals', 'compensating-control and monitoring evidence'],
  },
  Q24: {
    why: 'Cyber incidents can interrupt essential services even without data theft; recovery capability must be proven rather than assumed.',
    strong: 'A strong answer means critical services and recovery objectives are defined, backups protected and tested, recovery and crisis arrangements exercised and dependencies planned for.',
    evidence: ['BIA and recovery objectives', 'backup restoration tests', 'crisis exercises and continuity plans'],
  },
  Q25: {
    why: 'Security posture changes quickly; measurement and learning prevent controls and priorities from becoming stale.',
    strong: 'A strong answer means useful metrics and assurance results are reviewed by the right audiences, incidents and risk data generate lessons and improvement actions are tracked.',
    evidence: ['management security dashboards', 'lessons-learned records', 'improvement plans with owners and completion evidence'],
  },
};
