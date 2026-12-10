import type { ResumeProfile } from "@applypilot/validators";
import { containsPhrase, normalizeText, tokenize } from "../../lib/text.js";

export const SKILL_CATEGORIES = [
  "cloud",
  "containers",
  "iac",
  "ci-cd",
  "monitoring",
  "networking",
  "os",
  "scripting",
  "databases",
  "security",
  "ml",
  "data",
  "virtualization",
  "practices",
] as const;

export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

export interface SkillDefinition {
  key: string;
  label: string;
  category: SkillCategory;
  aliases: string[];
}

/**
 * Small, explicit vocabulary. The rules extractor and the resume evidence share
 * it, so "K8s" in a job and "Kubernetes" in a resume resolve to one requirement.
 * Keep aliases specific: a short alias is matched as a whole phrase.
 */
const SKILLS: SkillDefinition[] = [
  { key: "aws", label: "AWS", category: "cloud", aliases: ["amazon web services", "ec2", "s3", "lambda", "rds"] },
  { key: "azure", label: "Azure", category: "cloud", aliases: ["microsoft azure", "aks"] },
  { key: "gcp", label: "GCP", category: "cloud", aliases: ["google cloud", "google cloud platform", "gke", "bigquery"] },
  { key: "oracle-cloud", label: "Oracle Cloud", category: "cloud", aliases: ["oracle cloud infrastructure", "oci"] },
  { key: "kubernetes", label: "Kubernetes", category: "containers", aliases: ["k8s", "eks", "openshift"] },
  { key: "docker", label: "Docker", category: "containers", aliases: ["containerization", "containerisation"] },
  { key: "helm", label: "Helm", category: "containers", aliases: [] },
  { key: "service-mesh", label: "Service mesh", category: "containers", aliases: ["istio", "linkerd", "envoy"] },
  { key: "terraform", label: "Terraform", category: "iac", aliases: [] },
  { key: "ansible", label: "Ansible", category: "iac", aliases: [] },
  { key: "cloudformation", label: "CloudFormation", category: "iac", aliases: ["cloud formation"] },
  { key: "pulumi", label: "Pulumi", category: "iac", aliases: [] },
  { key: "chef", label: "Chef", category: "iac", aliases: [] },
  { key: "puppet", label: "Puppet", category: "iac", aliases: [] },
  { key: "jenkins", label: "Jenkins", category: "ci-cd", aliases: [] },
  { key: "github-actions", label: "GitHub Actions", category: "ci-cd", aliases: ["github action"] },
  { key: "gitlab-ci", label: "GitLab CI", category: "ci-cd", aliases: ["gitlab ci cd", "gitlab pipelines"] },
  { key: "azure-devops", label: "Azure DevOps", category: "ci-cd", aliases: ["azure pipelines"] },
  { key: "argocd", label: "Argo CD", category: "ci-cd", aliases: ["argo cd", "argocd"] },
  { key: "prometheus", label: "Prometheus", category: "monitoring", aliases: [] },
  { key: "grafana", label: "Grafana", category: "monitoring", aliases: [] },
  { key: "datadog", label: "Datadog", category: "monitoring", aliases: [] },
  { key: "cloudwatch", label: "CloudWatch", category: "monitoring", aliases: ["cloud watch"] },
  { key: "elk", label: "ELK", category: "monitoring", aliases: ["elasticsearch", "logstash", "kibana"] },
  { key: "splunk", label: "Splunk", category: "monitoring", aliases: [] },
  { key: "new-relic", label: "New Relic", category: "monitoring", aliases: ["newrelic"] },
  { key: "pagerduty", label: "PagerDuty", category: "monitoring", aliases: ["pager duty"] },
  { key: "opentelemetry", label: "OpenTelemetry", category: "monitoring", aliases: ["otel"] },
  { key: "tcp-ip", label: "TCP/IP", category: "networking", aliases: ["tcp ip"] },
  { key: "bgp", label: "BGP", category: "networking", aliases: [] },
  { key: "ospf", label: "OSPF", category: "networking", aliases: [] },
  { key: "dns", label: "DNS", category: "networking", aliases: [] },
  { key: "dhcp", label: "DHCP", category: "networking", aliases: [] },
  { key: "vpn", label: "VPN", category: "networking", aliases: ["site to site vpn", "ipsec"] },
  { key: "firewall", label: "Firewall", category: "networking", aliases: ["firewalls", "palo alto", "fortinet"] },
  { key: "cisco", label: "Cisco", category: "networking", aliases: ["cisco ios", "catalyst", "nexus"] },
  { key: "juniper", label: "Juniper", category: "networking", aliases: ["junos"] },
  { key: "sd-wan", label: "SD-WAN", category: "networking", aliases: ["sd wan", "velocloud", "viptela"] },
  { key: "meraki", label: "Meraki", category: "networking", aliases: ["cisco meraki"] },
  { key: "load-balancing", label: "Load balancing", category: "networking", aliases: ["f5", "haproxy", "nginx", "load balancer"] },
  { key: "network-security", label: "Network security", category: "networking", aliases: ["network segmentation", "acl"] },
  { key: "voip", label: "VoIP", category: "networking", aliases: ["sip", "qos"] },
  { key: "mpls", label: "MPLS", category: "networking", aliases: [] },
  { key: "linux", label: "Linux", category: "os", aliases: ["ubuntu", "rhel", "red hat", "centos", "debian"] },
  { key: "windows-server", label: "Windows Server", category: "os", aliases: ["windows server", "active directory"] },
  { key: "unix", label: "Unix", category: "os", aliases: [] },
  { key: "python", label: "Python", category: "scripting", aliases: [] },
  { key: "bash", label: "Bash", category: "scripting", aliases: ["shell scripting", "shell script", "zsh"] },
  { key: "powershell", label: "PowerShell", category: "scripting", aliases: ["power shell"] },
  { key: "go", label: "Go", category: "scripting", aliases: ["golang"] },
  { key: "javascript", label: "JavaScript", category: "scripting", aliases: ["js", "node js", "nodejs"] },
  { key: "typescript", label: "TypeScript", category: "scripting", aliases: [] },
  { key: "java", label: "Java", category: "scripting", aliases: [] },
  { key: "postgresql", label: "PostgreSQL", category: "databases", aliases: ["postgres"] },
  { key: "mysql", label: "MySQL", category: "databases", aliases: ["mariadb"] },
  { key: "sql-server", label: "SQL Server", category: "databases", aliases: ["mssql", "microsoft sql server"] },
  { key: "mongodb", label: "MongoDB", category: "databases", aliases: ["mongo"] },
  { key: "redis", label: "Redis", category: "databases", aliases: [] },
  { key: "snowflake", label: "Snowflake", category: "databases", aliases: [] },
  { key: "redshift", label: "Redshift", category: "databases", aliases: ["amazon redshift"] },
  { key: "dynamodb", label: "DynamoDB", category: "databases", aliases: ["dynamo db"] },
  { key: "cassandra", label: "Cassandra", category: "databases", aliases: [] },
  { key: "iam", label: "IAM", category: "security", aliases: ["identity and access management"] },
  { key: "zero-trust", label: "Zero trust", category: "security", aliases: ["zero trust architecture"] },
  { key: "soc2", label: "SOC 2", category: "security", aliases: ["soc2", "soc ii"] },
  { key: "pci", label: "PCI", category: "security", aliases: ["pci dss"] },
  { key: "hipaa", label: "HIPAA", category: "security", aliases: [] },
  { key: "siem", label: "SIEM", category: "security", aliases: ["security information and event management"] },
  { key: "vulnerability-management", label: "Vulnerability management", category: "security", aliases: ["vulnerability scanning", "nessus", "qualys"] },
  { key: "penetration-testing", label: "Penetration testing", category: "security", aliases: ["pen testing", "pentest"] },
  { key: "crowdstrike", label: "CrowdStrike", category: "security", aliases: [] },
  { key: "machine-learning", label: "Machine learning", category: "ml", aliases: ["ml", "artificial intelligence", "ai"] },
  { key: "pytorch", label: "PyTorch", category: "ml", aliases: [] },
  { key: "tensorflow", label: "TensorFlow", category: "ml", aliases: ["tensor flow"] },
  { key: "scikit-learn", label: "scikit-learn", category: "ml", aliases: ["sklearn", "scikit learn"] },
  { key: "mlflow", label: "MLflow", category: "ml", aliases: ["ml flow"] },
  { key: "kubeflow", label: "Kubeflow", category: "ml", aliases: [] },
  { key: "sagemaker", label: "SageMaker", category: "ml", aliases: ["sage maker"] },
  { key: "llm", label: "LLM", category: "ml", aliases: ["large language models", "large language model"] },
  { key: "nlp", label: "NLP", category: "ml", aliases: ["natural language processing"] },
  { key: "airflow", label: "Airflow", category: "data", aliases: ["apache airflow"] },
  { key: "spark", label: "Spark", category: "data", aliases: ["apache spark", "pyspark"] },
  { key: "kafka", label: "Kafka", category: "data", aliases: ["apache kafka"] },
  { key: "dbt", label: "dbt", category: "data", aliases: [] },
  { key: "databricks", label: "Databricks", category: "data", aliases: [] },
  { key: "hadoop", label: "Hadoop", category: "data", aliases: ["hdfs"] },
  { key: "etl", label: "ETL", category: "data", aliases: ["elt", "data pipelines", "data pipeline"] },
  { key: "data-warehouse", label: "Data warehouse", category: "data", aliases: ["data warehousing", "data lake"] },
  { key: "pandas", label: "pandas", category: "data", aliases: [] },
  { key: "vmware", label: "VMware", category: "virtualization", aliases: ["vsphere", "esxi", "vcenter"] },
  { key: "hyper-v", label: "Hyper-V", category: "virtualization", aliases: ["hyper v"] },
  { key: "proxmox", label: "Proxmox", category: "virtualization", aliases: [] },
  { key: "citrix", label: "Citrix", category: "virtualization", aliases: [] },
  { key: "sre", label: "SRE", category: "practices", aliases: ["site reliability", "site reliability engineering"] },
  { key: "devops", label: "DevOps", category: "practices", aliases: ["dev ops"] },
  { key: "incident-response", label: "Incident response", category: "practices", aliases: ["incident management", "on call", "on-call"] },
  { key: "automation", label: "Automation", category: "practices", aliases: ["automated", "automating"] },
  { key: "agile", label: "Agile", category: "practices", aliases: ["scrum", "kanban"] },
  { key: "itil", label: "ITIL", category: "practices", aliases: ["change management", "problem management"] },
  { key: "capacity-planning", label: "Capacity planning", category: "practices", aliases: ["capacity management", "performance tuning"] },
  { key: "disaster-recovery", label: "Disaster recovery", category: "practices", aliases: ["business continuity", "backup and recovery"] },
  { key: "observability", label: "Observability", category: "practices", aliases: ["telemetry"] },
  { key: "git", label: "Git", category: "practices", aliases: ["github", "gitlab", "bitbucket"] },
];

const CATEGORY_TERMS: Record<SkillCategory, string[]> = {
  cloud: ["cloud", "cloud platforms", "cloud infrastructure", "cloud computing"],
  containers: ["containers", "containerization", "containerisation", "container orchestration"],
  iac: ["infrastructure as code", "iac", "configuration management"],
  "ci-cd": ["ci cd", "cicd", "continuous integration", "continuous delivery", "continuous deployment", "deployment pipelines"],
  monitoring: ["monitoring", "observability", "logging", "alerting", "metrics"],
  networking: ["networking", "network engineering", "network operations", "network administration", "routing", "switching", "network infrastructure"],
  os: ["operating systems", "operating system", "system administration", "systems administration"],
  scripting: ["scripting", "programming", "programming languages", "software development"],
  databases: ["databases", "database administration", "database management"],
  security: ["security", "cybersecurity", "information security", "network security"],
  ml: ["machine learning", "ml", "artificial intelligence", "ai", "data science"],
  data: ["data engineering", "big data", "data pipelines", "data platform", "analytics"],
  virtualization: ["virtualization", "virtualisation", "virtual machines"],
  practices: ["practices", "methodologies", "devops practices", "sre practices"],
};

const CATEGORY_LABELS: Record<SkillCategory, string> = {
  cloud: "Cloud",
  containers: "Containers",
  iac: "Infrastructure as code",
  "ci-cd": "CI/CD",
  monitoring: "Monitoring",
  networking: "Networking",
  os: "Operating systems",
  scripting: "Scripting",
  databases: "Databases",
  security: "Security",
  ml: "Machine learning",
  data: "Data",
  virtualization: "Virtualization",
  practices: "Practices",
};

const TITLE_STOPWORDS = new Set([
  "senior",
  "sr",
  "staff",
  "lead",
  "principal",
  "junior",
  "jr",
  "mid",
  "i",
  "ii",
  "iii",
  "iv",
  "engineer",
  "engineering",
  "developer",
  "manager",
  "director",
  "specialist",
  "analyst",
  "consultant",
  "architect",
  "administrator",
  "admin",
  "the",
  "of",
  "and",
  "for",
]);

type NormalisedSkill = SkillDefinition & { normalisedAliases: string[] };

const NORMALISED_SKILLS: NormalisedSkill[] = SKILLS.map((skill) => ({
  ...skill,
  normalisedAliases: [skill.label, ...skill.aliases]
    .map((alias) => normalizeText(alias))
    .filter(Boolean),
}));

function longestPhraseMatch(text: string, phrases: string[]): string | null {
  const normalised = normalizeText(text);
  let best: string | null = null;
  for (const phrase of phrases) {
    if (!phrase) continue;
    if (` ${normalised} `.includes(` ${phrase} `) && (!best || phrase.length > best.length)) {
      best = phrase;
    }
  }
  return best;
}

/** First skill whose label or alias appears in the text. */
export function matchSkill(text: string): SkillDefinition | null {
  let best: NormalisedSkill | null = null;
  let bestLength = 0;
  for (const skill of NORMALISED_SKILLS) {
    for (const alias of skill.normalisedAliases) {
      if (alias.length > bestLength && containsPhrase(text, alias)) {
        best = skill;
        bestLength = alias.length;
      }
    }
  }
  return best ? SKILLS.find((skill) => skill.key === best!.key) ?? null : null;
}

/** Every skill named in the text, in vocabulary order. */
export function matchSkills(text: string): SkillDefinition[] {
  return NORMALISED_SKILLS.filter((skill) =>
    skill.normalisedAliases.some((alias) => containsPhrase(text, alias)),
  );
}

/** Canonical category for a group name or requirement category. */
export function matchCategory(text: string): SkillCategory | null {
  let best: SkillCategory | null = null;
  let bestLength = 0;
  for (const category of SKILL_CATEGORIES) {
    const terms = CATEGORY_TERMS[category].map((term) => normalizeText(term));
    for (const term of terms) {
      if (term.length > bestLength && containsPhrase(text, term)) {
        best = category;
        bestLength = term.length;
      }
    }
  }
  return best;
}

export function categoryLabel(category: SkillCategory): string {
  return CATEGORY_LABELS[category];
}

export function skillByKey(key: string): SkillDefinition | null {
  return SKILLS.find((skill) => skill.key === key) ?? null;
}

export function allSkills(): readonly SkillDefinition[] {
  return SKILLS;
}

export function titleTokens(value: string): string[] {
  return tokenize(value).filter((token) => !TITLE_STOPWORDS.has(token));
}

export interface ResumeEvidence {
  documentId: string;
  baseName: string;
  text: string;
  skillKeys: Set<string>;
  categories: Set<SkillCategory>;
  roleTexts: string[];
  roleTokens: string[];
  totalYears: number;
}

/**
 * Turns a parsed profile into the evidence the scorer reads. Skill groups and
 * their categories are both kept: a resume can cover "Cloud" by listing AWS
 * even when a job names the category rather than the tool.
 */
export function buildResumeEvidence(
  documentId: string,
  baseName: string,
  profile: ResumeProfile,
): ResumeEvidence {
  const roleTexts = [...profile.targeting.targetRoles, ...profile.derived.titlesHeld];
  const parts: string[] = [
    profile.targeting.headline ?? "",
    profile.summary,
    ...profile.derived.skillVocabulary,
    ...profile.skills.flatMap((group) => [group.category, ...group.items]),
    ...profile.experience.flatMap((role) => [
      role.title,
      role.company,
      ...role.bullets,
    ]),
    ...profile.certifications,
    ...profile.derived.companies,
  ];
  const text = parts.filter(Boolean).join("\n");

  const skillKeys = new Set<string>();
  for (const skill of NORMALISED_SKILLS) {
    if (skill.normalisedAliases.some((alias) => containsPhrase(text, alias))) {
      skillKeys.add(skill.key);
    }
  }

  const categories = new Set<SkillCategory>();
  for (const group of profile.skills) {
    const category = matchCategory(group.category);
    if (category) categories.add(category);
  }
  for (const key of skillKeys) {
    const skill = skillByKey(key);
    if (skill) categories.add(skill.category);
  }

  return {
    documentId,
    baseName,
    text,
    skillKeys,
    categories,
    roleTexts,
    roleTokens: roleTexts.flatMap((role) => titleTokens(role)),
    totalYears: profile.derived.totalYears,
  };
}
