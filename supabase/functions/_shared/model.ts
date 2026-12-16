import { z } from 'zod'
export const agreements = [
'I will uphold the values of Love, Devotion and Service.',
'I will treat everyone with dignity, kindness and respect.',
'I will collaborate responsibly with department leads and fellow volunteers.',
'I will communicate regarding my availability and commitments.',
'I will respect organizational and beneficiary confidentiality.',
'I consent to being contacted regarding my volunteer registration.',
'I freely choose to volunteer with HOLD Foundation and may stop volunteering at any time. I understand that this is an unpaid volunteer role and that I do not expect wages, a salary, or other compensation for my volunteer service.',
]
export const skills = ['Leadership','Teaching','Mentorship','Healthcare','Public speaking','Event management','Technology and IT','Artificial intelligence and automation','Finance and accounting','Photography','Videography','Graphic design','Writing','Translation','Legal and compliance','Business networking','Research','Data analysis','Cooking','Transportation and logistics','Other']
export const hours = ['1–3','4–6','7–10','More than 10']
export const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
export const schedules = ['Weekdays','Weekends','Both']
export const modes = ['In-person','Virtual','Hybrid']
export const commitments = ['Long-term','Short-term','Project-based','Event-only']
export const responsibilities = ['General volunteer','Team member','Project coordinator','Department leader','Occasional volunteer']
export const choices = ['Yes','No','Maybe']
export const statuses = ['New','Under Review','Contacted','Approved','Assigned','Active','Inactive','Withdrawn']
export const assignments = ['Interested','Assigned','Active','Inactive']
export const questionTypes = ['short','long','email','phone','url','radio','multi','select','choice']
export const boardRoles = ['President & Chairperson','Vice President','Secretary','Treasurer'] as const
export const maxPhotoBytes = 768 * 1024
export const maxPhotoDimension = 1600
const photoSchema = z.string().max(Math.ceil(maxPhotoBytes/3)*4).regex(/^\/9j\/[A-Za-z0-9+/]*={0,2}$/)
const required = z.string().trim().min(1,'This field is required').max(120)
const long = z.string().trim().max(2000)
const id = z.number().int().positive()
const pick = (items: string[]) => z.string().refine(x=>items.includes(x),'Select an option')
const multi = (items: string[]) => z.array(pick(items)).max(items.length).refine(x=>new Set(x).size===x.length)
const phone = z.string().trim().regex(/^\+?[\d(). -]{7,30}$/,'Enter a valid phone number').refine(x=>x.replace(/\D/g,'').length>=7,'Enter a valid phone number')
export const webUrl = z.string().trim().max(500).url().refine(x=>/^https?:\/\//i.test(x),'Use an HTTP or HTTPS URL')
export const personalSchema = z.object({
 first_name:required,last_name:required,email:z.string().trim().max(254).email(),phone,city:required,state:z.string().trim().max(120),country:required,
 profession:z.string().trim().max(120),education:long,contact:pick(['Email','Phone']),experience:long,motivation:long,
})
export const selectionSchema = z.object({ departments:z.array(id).max(30).refine(x=>new Set(x).size===x.length),primary:z.number().int().nonnegative(),secondary:id.nullable(),flexible:z.boolean(),leadership:z.boolean(),board_role:z.enum(boardRoles).optional() }).superRefine((x,ctx)=>{
 if (!x.departments.length && !x.board_role) ctx.addIssue({code:'custom',path:['departments'],message:'Select a department or a board officer role'})
 if (x.departments.length ? !x.departments.includes(x.primary) : x.primary!==0) ctx.addIssue({code:'custom',path:['primary'],message:'Choose a primary department'})
 if(x.secondary!==null && (!x.departments.includes(x.secondary)||x.secondary===x.primary)) ctx.addIssue({code:'custom',path:['secondary'],message:'Choose a different selected department'})
})
export const availabilitySchema = z.object({hours:pick(hours),days:multi(days),schedule:pick(schedules),mode:pick(modes),commitment:pick(commitments),start_date:z.union([z.string().date(),z.literal('')]),meetings:pick(choices),orientation:pick(choices),collaboration:pick(choices),responsibility:pick(responsibilities)})
export const skillsSchema = z.object({selected:multi(skills),additional:long,resources:long,projects:long,comments:long})
export const answerSchema = z.object({version:id,value:z.union([long,z.array(z.string().trim().max(500)).max(80)]),other:z.string().trim().max(500).optional()})
export const applicationSchema = z.object({personal:personalSchema,selection:selectionSchema,availability:availabilitySchema,skills:skillsSchema,agreements:z.array(z.boolean()).length(agreements.length).refine(x=>x.every(Boolean),'Accept every agreement'),privacy_version:id,answers:z.record(z.string(),answerSchema),photo:photoSchema.optional()})
export const submissionSchema = z.object({application:applicationSchema,token:z.string().min(1).max(2048),request_id:z.string().uuid()})
export type Application = z.infer<typeof applicationSchema>
export type Answer = z.infer<typeof answerSchema>
export type Question = {id:number;department_id:number;label:string;type:string;options:string[];required:boolean;position:number;version:number}
export type Department = {id:number;name:string;description:string;lead:string;activities:string[];active:boolean;display_order:number}
export type Settings = {contact_email:string;contact_phone:string;address:string;social:Record<string,string>;about:string;registration_number:string;achievements:string;impact:string;privacy_notice:string;privacy_version:number;privacy_approved:boolean;retention_days:number}
export function answerError(q:Question, a?:Answer) {
 const v=typeof a?.value==='string'?a.value.trim():a?.value
 if(a && a.version!==q.version) return 'This question changed. Reload the form and answer it again.'
 if(v===undefined||v===''||(Array.isArray(v)&&!v.length)) return q.required?'This question is required':a?.other?'Select Other first':undefined
 if(q.type==='multi') {
  if(!Array.isArray(v)||v.some(x=>!q.options.includes(x))||new Set(v).size!==v.length) return 'Choose from the listed options'
 } else {
  if(typeof v!=='string') return 'Enter one answer'
  if(['radio','select','choice'].includes(q.type)&&!(q.type==='choice'?choices:q.options).includes(v)) return 'Choose from the listed options'
  if(q.type==='email'&&!z.string().email().safeParse(v).success) return 'Enter a valid email'
  if(q.type==='phone'&&!phone.safeParse(v).success) return 'Enter a valid phone number'
  if(q.type==='url'&&!webUrl.safeParse(v).success) return 'Enter a valid web address'
  if(q.type==='short'&&v.length>120) return 'Use 120 characters or fewer'
 }
 if(a?.other && !(Array.isArray(v)?v.includes('Other'):v==='Other')) return 'Select Other first'
}
export function activeAnswers(answers:Application['answers'], questions:Question[], selected:number[]) {
 return Object.fromEntries(questions.filter(q=>selected.includes(q.department_id)&&answers[q.id]).map(q=>[q.id,answers[q.id]]))
}
export function csvCell(value:unknown) {
 const text = String(value ?? '')
 return '"' + (/^[\s\u0000-\u001f]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(text) ? "'" + text : text).replaceAll('"','""') + '"'
}
