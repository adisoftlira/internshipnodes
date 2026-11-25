export type Region = 'Central' | 'Eastern' | 'Northern' | 'Western';

export const regions: { name: Region; towns: string }[] = [
  { name: 'Central', towns: 'Kampala, Wakiso, Masaka, Mukono' },
  { name: 'Eastern', towns: 'Jinja, Mbale, Soroti, Tororo' },
  { name: 'Northern', towns: 'Gulu, Lira, Arua, Kitgum' },
  { name: 'Western', towns: 'Mbarara, Fort Portal, Kabale, Hoima' },
];

export type Placement = {
  id: number;
  host: string;
  role: string;
  town: string;
  region: Region;
  slots: number;
  support: 'Paid' | 'Transport' | 'Unpaid';
};

export const placements: Placement[] = [
  { id: 1, host: 'Stanbic Bank', role: 'Finance Intern', town: 'Kampala', region: 'Central', slots: 5, support: 'Paid' },
  { id: 2, host: 'Jinja Solar Works', role: 'Electrical Engineering Intern', town: 'Jinja', region: 'Eastern', slots: 3, support: 'Transport' },
  { id: 3, host: 'Lira City Council', role: 'Accounting & IT Intern', town: 'Lira', region: 'Northern', slots: 8, support: 'Transport' },
  { id: 4, host: 'Mbarara Dairy Co-op', role: 'Agribusiness Intern', town: 'Mbarara', region: 'Western', slots: 6, support: 'Transport' },
  { id: 5, host: 'Gulu Community Clinic', role: 'Nursing & Lab Intern', town: 'Gulu', region: 'Northern', slots: 4, support: 'Unpaid' },
  { id: 6, host: 'Mbale Hotel & Tours', role: 'Hospitality Intern', town: 'Mbale', region: 'Eastern', slots: 0, support: 'Paid' },
  { id: 7, host: 'Fort Portal Tea Estates', role: 'Agronomy Intern', town: 'Fort Portal', region: 'Western', slots: 2, support: 'Paid' },
  { id: 8, host: 'Kampala Digital Studio', role: 'Software Intern', town: 'Kampala', region: 'Central', slots: 5, support: 'Paid' },
];

export const roleViews = [
  { id: 'student', label: 'Student', note: 'Track placements, hours, and skills.' },
  { id: 'host', label: 'Host supervisor', note: 'Review logbooks and support interns.' },
  { id: 'university', label: 'University coordinator', note: 'Follow placements across regions.' },
  { id: 'admin', label: 'Platform admin', note: 'Monitor hosts and open opportunities.' },
] as const;

export type LogEntry = {
  id: number;
  week: number;
  topic: string;
  tasks: string;
  result: string;
  hours: number;
  status: 'signed' | 'pending';
  supervisorNote?: string;
};

export const starterLogbook: LogEntry[] = [
  { id: 1, week: 1, topic: 'Double-entry bookkeeping', tasks: 'Posted daily receipts into the ledger and filed vouchers.', result: 'The ledger balanced with no variance.', hours: 40, status: 'signed', supervisorNote: 'Good start; keep the files tidy.' },
  { id: 2, week: 2, topic: 'Customer due diligence', tasks: 'Helped review new account documents at the service desk.', result: 'Reviewed 25 files with no errors.', hours: 40, status: 'signed', supervisorNote: 'Accurate work.' },
  { id: 3, week: 3, topic: 'Bank reconciliation', tasks: 'Matched statements to the cash book for three branches.', result: 'Found two unrecorded charges.', hours: 38, status: 'pending' },
];

export type Skill = { name: string; level: number; endorsed: boolean };
export const starterSkills: Skill[] = [
  { name: 'Bookkeeping', level: 70, endorsed: true },
  { name: 'Excel for finance', level: 55, endorsed: false },
  { name: 'Report writing', level: 40, endorsed: false },
  { name: 'Customer service', level: 65, endorsed: true },
];

export const cvChecklist = [
  'One or two pages, saved as PDF',
  'Phone as +256 7XX XXX XXX and a professional email',
  'Career objective naming the field you want to practise',
  'Education with university, course, expected graduation, UCE and UACE results',
  'Projects, leadership or volunteer work with real outcomes',
  'Two referees with titles and working phone numbers',
];

export const reportChapters = [
  'Declaration and acknowledgement',
  'Abstract',
  'Chapter 1: Introduction',
  'Chapter 2: Host organisation profile',
  'Chapter 3: Tasks and experience',
  'Chapter 4: Challenges and skills gained',
  'Chapter 5: Conclusion and recommendations',
];

export type CalendarEvent = {
  title: string;
  daysAhead: number;
  time: string;
  venue: string;
  category: string;
};

export const events: CalendarEvent[] = [
  { title: 'Field attachment orientation', daysAhead: 2, time: '10:00', venue: 'Makerere University, Kampala', category: 'Orientation' },
  { title: 'Host organisations meet-up', daysAhead: 5, time: '14:00', venue: 'Kampala', category: 'Networking' },
  { title: 'CV and interview clinic', daysAhead: 8, time: '09:30', venue: 'Gulu University', category: 'Workshop' },
  { title: 'Placement deadline, Intake A', daysAhead: 12, time: '17:00', venue: 'Online', category: 'Deadline' },
  { title: 'Tech internship fair', daysAhead: 15, time: '11:00', venue: 'Kampala Digital Studio', category: 'Fair' },
  { title: 'Mobile money payments walkthrough', daysAhead: 19, time: '15:00', venue: 'Online (Zoom)', category: 'Webinar' },
  { title: 'Healthcare interns briefing', daysAhead: 23, time: '08:30', venue: 'Mbarara Regional Referral Hospital', category: 'Orientation' },
  { title: 'Careers week open day', daysAhead: 29, time: '10:00', venue: 'Kyambogo University', category: 'Fair' },
];

export const faqs = [
  { question: 'Do students pay to use InternshipNodes?', answer: 'Browsing and applying are free. Optional coaching services such as CV review can be offered separately; payments are not enabled in this frontend.' },
  { question: 'How do I know an internship is real?', answer: 'Host organisations should be verified before a listing is treated as confirmed. Report anything suspicious to the platform team.' },
  { question: 'Can an organisation without a website post?', answer: 'Yes. A name, town, and contact number can be enough to begin verification.' },
  { question: 'How does the logbook work?', answer: 'Students record weekly learning and tasks. A supervisor reviews and signs entries, while a coordinator can follow progress.' },
  { question: 'Which universities and colleges can join?', answer: 'Universities, technical institutes, and colleges across Uganda can participate.' },
];

export const resourceTemplates = [
  { title: 'Weekly logbook entry', body: 'Week number:\nTheory applied:\nTasks completed:\nResult or lesson:\nHours worked:\nSupervisor comment:' },
  { title: 'Internship report outline', body: 'Cover page, declaration, acknowledgement, abstract\nChapter 1: Introduction and objectives\nChapter 2: Host organisation profile\nChapter 3: Tasks and experience by week\nChapter 4: Challenges and skills gained\nChapter 5: Conclusion and recommendations\nReferences and appendices' },
  { title: 'Request letter to a host', body: 'Dear Human Resource Manager,\n\nI am a Year __ student of __ at __ seeking a __-week field attachment from __ to __. My course requires practical training in __. I have attached my CV and introduction letter.\n\nYours faithfully,\nName, Phone' },
];

export const partnerInstitutions = [
  { name: 'Makerere University', town: 'Kampala', region: 'Central' },
  { name: 'Kyambogo University', town: 'Kampala', region: 'Central' },
  { name: 'Gulu University', town: 'Gulu', region: 'Northern' },
  { name: 'Mbarara University of Science and Technology', town: 'Mbarara', region: 'Western' },
  { name: 'Busitema University', town: 'Tororo', region: 'Eastern' },
  { name: 'Uganda Christian University', town: 'Mukono', region: 'Central' },
];

export const coachingOptions = [
  { title: 'CV review by a recruiter', price: 15000 },
  { title: 'Outline review', price: 20000 },
  { title: 'Coaching and editing', price: 60000 },
  { title: 'Formatting and originality check', price: 30000 },
];

export function eventDate(daysAhead: number, anchor = new Date()): Date {
  const date = new Date(anchor);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + daysAhead);
  return date;
}

export function formatUGX(amount: number): string {
  return `UGX ${amount.toLocaleString('en-UG')}`;
}
