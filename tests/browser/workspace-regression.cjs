// Run from the frontend root after building with the localhost API override.

const {createServer}=require('node:http');
const {spawn}=require('node:child_process');
const {mkdtempSync,readFileSync,writeFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join,extname}=require('node:path');
const {setTimeout:pause}=require('node:timers/promises');
const assert=require('node:assert/strict');
const temp=mkdtempSync(join(tmpdir(),'gbk-reception-'));
const server = createServer((request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  const assetPath = /^\/assets\/[\w.-]+\.(?:js|css)$/.test(pathname);
  if (pathname.startsWith('/assets/') && !assetPath) {
    response.writeHead(404).end();
    return;
  }

  const file = assetPath ? pathname.slice(1) : 'index.html';
  const contentType = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[extname(file)];
  try {
    const content = readFileSync(join(process.env.GBK_BROWSER_BUILD || join(process.cwd(), 'dist'), file));
    response.writeHead(200, { 'Content-Type': contentType }).end(content);
  } catch {
    response.writeHead(404).end();
  }
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',[
   '--headless=new','--disable-gpu','--disable-gpu-compositing','--in-process-gpu','--remote-debugging-port=0','--no-first-run','--disable-background-networking',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--user-data-dir='+temp
 ],{stdio:['ignore','ignore','inherit'],windowsHide:true});
 const timeout=setTimeout(()=>{browser.kill();process.exit(1)},180000);
 try {
 let endpoint;
 for(let i=0;i<60&&!endpoint;i++){
   try { endpoint=readFileSync(join(temp,'DevToolsActivePort'),'utf8').trim().split(/\r?\n/); }
   catch { await pause(100); }
 }
 if(!endpoint) throw Error('Chrome did not open its local debugging socket.');
 console.log('Debugger announced'); const ws=new WebSocket('ws://127.0.0.1:'+endpoint[0]+endpoint[1]);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve);ws.addEventListener('error',reject);});
 const pending=new Map();let seq=0;
 ws.addEventListener('message',event=>{
   const data=JSON.parse(event.data);
   const callback=pending.get(data.id);if(callback){pending.delete(data.id);callback(data);}
 });
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
   const id=++seq;pending.set(id,result=>result.error?reject(Error(JSON.stringify(result.error))):resolve(result.result));
   ws.send(JSON.stringify({id,method,params,sessionId}));
 });
  console.log('Debugger connected'); const {targetId}=(await send('Target.getTargets')).targetInfos.find(t=>t.type==='page'); console.log('Page identified');
 const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
 const call=(method,params)=>send(method,params,sessionId);
 const evaluate=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 console.log('Attached'); await call('Page.enable'); console.log('Page enabled');
const transformationMocks = function transformationMocks() {
 const real=window.fetch;
 window.fixture = {
   writes: [], discardPrompts: 0,
   consultations: {
     1: { queueEntryId:1,patientVisitId:21,consultationStatus:"DRAFT",chiefComplaints:"Synthetic clinician-presenting complaint.",patientReportedComplaints:"Synthetic original check-in complaint for visit 21." },
     2: { queueEntryId:2,patientVisitId:22,consultationStatus:"DRAFT",chiefComplaints:"Separate clinician-presenting complaint.",patientReportedComplaints:"Synthetic original check-in complaint for visit 22." },
     7: { queueEntryId:7,patientVisitId:28,consultationStatus:"SIGNED",patientReportedComplaints:null }
   },
   failedConsultationQueueId: null
 };
 window.confirm=()=>{window.fixture.discardPrompts++;return false;};
 const doctorMail="doctor@example.invalid", staffMail="staff@example.invalid";
 const base={patientId:1,patientAge:40,patientGender:"Other",patientMobile:"9000000001",checkedInAt:"2026-12-05T10:00:00",emergencyPriority:true,emergencyNote:null,waitingSeconds:1490880};
 const doctorQueue=[{...base,queueEntryId:1,patientVisitId:21,patientName:"Consultation fixture",status:"IN_CONSULTATION",encounterType:"NEW"},{...base,patientId:2,queueEntryId:2,patientVisitId:22,patientName:"Second consultation",status:"IN_CONSULTATION",encounterType:"NEW"},{...base,patientId:3,queueEntryId:7,patientVisitId:28,patientName:"Signed fixture",status:"CONSULTATION_SIGNED",encounterType:"NEW"}];
 window.fixture.doctorQueue=doctorQueue;
 const nurse={...base,queueEntryId:3,patientVisitId:23,patientName:"Nursing fixture",assignedDoctorName:"Test Doctor",status:"CLAIMED",claimedByStaffId:3};
 const intake={recordId:4,queueEntryId:3,nurseStaffId:3,revision:1,recordState:"DRAFT",recordedAt:"2026-12-05T10:00:00",temperatureC:36};
 const bills=[{patientVisitId:31,patientId:1,patientName:"First billing fixture",consultationStatus:"SIGNED",checkoutStatus:"PENDING",outstandingBalance:0,invoiceTotal:0,amountPaid:0,refundedAmount:0,adjustmentAmount:0,checkoutBlockers:[]},{patientVisitId:32,patientId:2,patientName:"Second billing fixture",consultationStatus:"SIGNED",checkoutStatus:"PENDING",outstandingBalance:0,invoiceTotal:0,amountPaid:0,refundedAmount:0,adjustmentAmount:0,checkoutBlockers:[]}];
 window.fetch=async(input,init)=>{
   const p=new URL(input,location.href).pathname;
   if(!p.startsWith("/api/")) return real(input,init);
   if(p.endsWith("/csrf")) return Response.json({csrfToken:"mock"});
   if(p==="/api/auth/doctor/refresh") return Response.json({accessToken:"mock",doctorEmail:doctorMail});
   if(p==="/api/auth/staff/refresh") return Response.json({accessToken:"mock",email:staffMail});
   if(p==="/api/doctors/me") return Response.json({doctorId:1,fullName:"Test Doctor",email:doctorMail,specialization:"Test"});
   if(p==="/api/staff/me") return Response.json({staffId:3,fullName:"Test Staff",email:staffMail,roles:new URLSearchParams(location.search).get("fixtureRole")==="nurse"?["NURSE"]:["NURSE","CHECKOUT","RECEPTION"]});
   if(p==="/api/doctor-opd/queue") return Response.json(window.fixture.doctorQueue);
   const consultationPath=p.match(/^\/api\/doctor-opd\/queue\/(\d+)\/consultation$/);
   if(consultationPath) {
     const queueId=Number(consultationPath[1]);
     if(window.fixture.failedConsultationQueueId===queueId) return Response.json({message:"Synthetic consultation unavailable"},{status:503});
     const response=window.fixture.consultations[queueId] ?? {queueEntryId:queueId,patientVisitId:0,consultationStatus:"DRAFT"};
     if(init?.method==="PUT") {
       const body=JSON.parse(init.body);
       window.fixture.writes.push({path:p,body});
       Object.assign(response,body);
     }
     return Response.json(response);
   }
   if(p.endsWith("/nursing-intake")) return Response.json({intake:{...intake,bpSystolic:120,bpDiastolic:80},nurseName:"Test Nurse",handoffAt:intake.recordedAt});
   if(p==="/api/nursing/queue") return Response.json([nurse]);
   if(p==="/api/staff/opd/overview") {
     const overviewState=new URLSearchParams(location.search).get("staffOverviewState");
     if(overviewState==="empty") return Response.json({
       snapshot:{clinicDate:"2026-12-07",timezone:"Asia/Kolkata",snapshotTimestamp:"2026-12-07T10:00:00",authorizedScope:"RECEPTION,NURSE,CHECKOUT",pagination:{page:0,size:200,returnedElements:0,hasMore:false,truncated:false}},
       summary:{todaysVisits:0,waitingForDoctor:0,withDoctor:0,completedCheckout:0},
       flow:{intake:[],waiting:[],consultation:[],checkout:[]},reconciliationRequiredCount:0
     });
     if(overviewState==="error") return Response.json({message:"Synthetic overview unavailable"},{status:503});
     if(overviewState==="restricted") return Response.json({message:"Role revoked"},{status:403});
     return Response.json({
     snapshot:{clinicDate:"2026-12-07",timezone:"Asia/Kolkata",snapshotTimestamp:"2026-12-07T10:00:00",authorizedScope:"RECEPTION,NURSE,CHECKOUT",pagination:{page:0,size:200,returnedElements:4,hasMore:false,truncated:false}},
     summary:{todaysVisits:6,waitingForDoctor:2,withDoctor:1,completedCheckout:3},
     flow:{
       intake:[{visitId:23,patientId:42,patientName:"Nursing fixture",visitDate:"2026-12-07",assignedDoctorName:"Test Doctor",stage:"intake",status:"Nursing intake claimed",emergencyPriority:true,checkInTimestamp:"2026-12-07T09:30:00",waitingSourceTimestamp:"2026-12-07T09:30:00",action:"OPEN_OPD_QUEUE"}],
       waiting:[{visitId:24,patientId:43,patientName:"Waiting fixture",visitDate:"2026-12-07",assignedDoctorName:"Test Doctor",stage:"waiting",status:"Waiting for doctor",emergencyPriority:false,checkInTimestamp:"2026-12-07T09:20:00",waitingSourceTimestamp:"2026-12-07T09:20:00",action:"OPERATIONAL_STATUS"}],
       consultation:[{visitId:25,patientId:44,patientName:"Consultation fixture",visitDate:"2026-12-07",assignedDoctorName:"Test Doctor",stage:"consultation",status:"Active consultation",emergencyPriority:false,checkInTimestamp:"2026-12-07T09:10:00",waitingSourceTimestamp:"2026-12-07T09:10:00",action:"OPERATIONAL_STATUS"}],
       checkout:[{visitId:26,patientId:45,patientName:"Checkout fixture",visitDate:"2026-12-06",assignedDoctorName:"Test Doctor",stage:"checkout",status:"Pending checkout",emergencyPriority:false,checkInTimestamp:"2026-12-06T09:00:00",waitingSourceTimestamp:"2026-12-06T10:00:00",action:"OPEN_BILLING"}]
     },
     reconciliationRequiredCount:0
   });
   }
   if(p==="/api/nursing/visits/23/intake-context") return Response.json({
     patientVisitId:23,queueEntryId:3,status:"CLAIMED",ownedByCurrentNurse:true,
     patientReportedComplaints:"Synthetic complaint recorded at check-in.",handoff:null,
   });
   if(p==="/api/nursing/queue/3/intakes") {
     if(init?.method==="POST") {
       window.fixture.writes.push(p);
       return Response.json({...intake,...JSON.parse(init.body),recordId:5,revision:2});
     }
     return Response.json([intake]);
   }
   if(p==="/api/billing/checkout-queue") return Response.json(bills);
   if(p==="/api/billing/encounters/31/invoices") {
     await new Promise(resolve=>setTimeout(resolve,400));
     return Response.json({message:"Old invoice failure"},{status:503});
   }
   if(p.includes("/encounters/32/invoices")) return Response.json([]);
   if(p==="/api/reception/queue-summary") return Response.json({waitingForNursing:0,emergencyWaiting:0});
   return Response.json([]);
 };
};


 function matrixMocks(){
  transformationMocks();
  const base=window.fetch;
  const doctor={id:8,fullName:"Fixture Doctor",email:"directory@example.invalid",enabled:true,approvalStatus:"APPROVED",specialization:"General medicine",mobileNumber:null,qualification:null,medicalRegistrationNumber:null,createdAt:null};
  const patient={id:9,fullName:"Fixture Patient",age:44,gender:"Other",phone:"9000000009",visitDate:"2026-04-20"};
  const follow={followUpId:51,visitId:60,originalVisitId:60,patientId:9,patientName:patient.fullName,followUpDate:"2026-12-09",status:"SCHEDULED",followUpNotes:"Synthetic follow-up note to verify that longer clinical scheduling notes wrap within the available table column without clipping or creating horizontal overflow.",checkedInVisitId:null};
  const staff={id:3,staffId:3,fullName:"Fixture Staff",email:"staff@example.invalid",enabled:true,mobileNumber:null,createdAt:null,roles:["RECEPTION","NURSE","CHECKOUT"]};
  const counters={totalPatients:4,todaysVisits:2,availableDoctors:1,pendingFollowUps:1,registeredRecords:4,clinicalNotes:2};
  window.fetch=(input,init)=>{
   const u=new URL(input,location.href), p=u.pathname;
   if(p.endsWith('/refresh') && location.pathname.endsWith('/login') && !location.search.includes('fixtureSession')) return Promise.resolve(new Response(null,{status:401}));
   if(p==='/api/auth/admin/refresh') return Promise.resolve(Response.json({accessToken:'mock',adminEmail:'admin@example.invalid'}));
   if(p==='/api/patients' || p==='/api/patients/paged') return Promise.resolve(Response.json({content:[patient],totalElements:1,totalPages:1}));
   const state=new URLSearchParams(location.search).get("queueState");
   if(p==='/api/doctor-opd/queue' && state==="empty") return Promise.resolve(Response.json([]));
   if(p==='/api/doctor-opd/queue' && state==="error") return Promise.resolve(Response.json({message:"Fixture unavailable"},{status:503}));
   if(p==='/api/doctor-opd/queue' && state==="loading") return new Promise(()=>{});
   const data={
    '/api/patients/9/visits':[{id:25,patientId:9,visitDate:"2026-12-05",chiefComplaints:"Synthetic follow-up visit"}],
    '/api/patients/9/follow-ups':[],
    '/api/dashboard/stats': counters,
    '/api/doctors': [doctor], '/api/reception/doctors':[{doctorId:8,fullName:doctor.fullName,specialization:doctor.specialization}],
    '/api/visits/today': [{id:25,patientId:5,patientName:'First visit fixture',visitDate:'2026-12-05'},{id:26,patientId:6,patientName:'Second visit fixture',visitDate:'2026-12-05'}],
    '/api/follow-ups': [follow], '/api/follow-ups/upcoming':[follow],
    '/api/reception/follow-ups':[follow],
    '/api/reception/patients/directory':{records:[{patientId:9,fullName:patient.fullName,age:44,gender:"Other",mobileNumber:patient.phone,registeredVisitDate:patient.visitDate}],totalRegistered:1,totalElements:1,totalPages:1,page:0},
    '/api/admin/doctors':[doctor],'/api/admin/doctors/pending':[{...doctor,id:10,approvalStatus:'PENDING'}],
    '/api/admin/doctors/paged':{content:[doctor],totalPages:1,totalElements:1,number:0,size:20,first:true,last:true},
    '/api/admin/doctors/approval-history':{content:[],page:0,size:25,totalElements:0,hasNext:false},
    '/api/admin/staff':[staff], '/api/admin/billing/services':[], '/api/admin/billing/invoices':[],
   };
   return p in data?Promise.resolve(Response.json(data[p])):base(input,init);
  };
 }
 await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+transformationMocks.toString()+')();('+matrixMocks.toString().replace('transformationMocks();','')+')()'});
 const stage=process.argv[2]||'final';
 const dims=stage==='doctor-patient-records'
   ? [[1920,1080,'wide'],[1536,864,'large-desktop'],[1440,900,'desktop'],[1366,768,'laptop'],[820,900,'tablet'],[390,844,'mobile']]
   : [[1920,1080,'wide'],[1440,900,'desktop'],[1366,768,'laptop'],[820,900,'tablet'],[390,844,'mobile']];
 const report=process.env.GBK_BROWSER_REPORT || (stage==='directory-after'
   ? join(process.cwd(),'reports','staff-phase-4','after')
   : stage==='staff-phase-6'
     ? join(process.cwd(),'reports','staff-phase-6','final')
     : stage==='doctor-patient-reported-complaints'
       ? join(process.cwd(),'reports','doctor-patient-reported-complaints')
       : stage==='doctor-follow-ups-styling'
         ? join(process.cwd(),'reports','doctor-follow-ups-styling','after')
       : stage==='doctor-patient-records'
         ? join(process.cwd(),'reports','doctor-patient-records')
       : join(process.cwd(),'reports',stage==='doctor-portal' ? 'doctor-portal' : stage==='visual' ? 'visual-review' : 'autonomous-review',stage==='visual' || stage==='doctor-portal' ? 'after' : stage));
 require('node:fs').mkdirSync(report,{recursive:true});
 const results=[];
 async function wait(expression){
   for(let i=0;i<40;i++){if(await evaluate(expression))return true;await pause(55);}
   return false;
 }
 async function view(name,query){
   const rendered=await wait('Boolean(document.querySelector('+JSON.stringify(query)+')?.getClientRects().length)');
   if(!rendered){results.push({name,rendered:false});return;}
   if(stage==='doctor-patient-records' && name!=="doctor-patient-records-directory") await evaluate(`(() => {
     const node = document.querySelector(${JSON.stringify(query)});
     node.style.scrollMarginTop = "84px";
     node.scrollIntoView({block:"start"});
   })()`);
   await pause(350);
   for(const [width,height,device] of dims){
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    if(stage==='doctor-portal' && /^doctor-(clinical-notes|nursing-history|prescription-editor|investigations|referrals|signed-consultation|patient-history)$/.test(name)){
      await evaluate('document.querySelector('+JSON.stringify(query)+')?.scrollIntoView({block:"start"});true');
    }
    await pause(85);
    const measure=await evaluate(`(()=>({viewport:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth,
      deviceScale:devicePixelRatio, pageScale:visualViewport.scale,
      typography:Object.fromEntries(Object.entries({page:'.top-header h1,.staff-task-heading h1,.admin-topbar h1,.unified-auth-card h1',section:'main h2,.consultation-preview h2',navigation:'.sidebar-link:not([disabled]),.staff-task-sidebar nav a,.admin-navigation button',cell:'tbody td',input:'input:not([type=hidden])'}).map(([key,selector])=>{
        const element=[...document.querySelectorAll(selector)].find(node=>node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden');
        return [key,element?{font:getComputedStyle(element).fontSize,height:Math.round(element.getBoundingClientRect().height)}:null];
      })),
      title:[...document.querySelectorAll('h1,h2')].filter(e=>e.getClientRects().length).slice(0,3).map(e=>e.textContent),
      unlabelled:[...document.querySelectorAll('button')].filter(e=>e.getClientRects().length&&!e.textContent.trim()&&!e.getAttribute('aria-label')&&!e.getAttribute('title')).length,
      hasError:[...document.querySelectorAll('[role=alert]')].some(e=>e.getClientRects().length)}))()`);
    results.push({name,device,rendered:true,...measure});
    if(stage!=='baseline' || device==='desktop'){
      const capture=await call('Page.captureScreenshot',{format:'png'});
      writeFileSync(join(report,name+'-'+device+'.png'),Buffer.from(capture.data,'base64'));
    }
   }
   await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 }
 if(stage==='doctor-patient-records'){
   await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
   await go('/dashboard');
   assert.ok(await wait('Boolean(document.querySelector(".app-sidebar button"))'));
   await evaluate(`(() => {
     const base=window.fetch;
     const patients=[
       {id:9,fullName:"Asha Patel",age:34,gender:"Female",phone:"9000000009",email:"asha@example.invalid",visitDate:"2024-12-01",doctor:"Fixture Doctor"},
       {id:10,fullName:"Milan Rao",age:28,gender:"Male",phone:"9000000010",email:"milan@example.invalid",visitDate:"2025-02-14",doctor:"Fixture Doctor"},
       {id:11,fullName:"Zoya Khan",age:null,gender:"Female",phone:null,email:null,visitDate:null,doctor:null},
       ...Array.from({length:20},(_,index)=>({id:1000+index,fullName:"Patient "+String(index+1).padStart(3,"0"),age:25+index,gender:index%2?"Female":"Male",phone:"9000001"+String(index).padStart(3,"0"),email:null,visitDate:"2025-03-"+String((index%28)+1).padStart(2,"0"),doctor:"Fixture Doctor"}))
     ];
     const visits=[
       {id:601,patientId:9,visitNumber:1,visitDate:"2025-11-18",doctor:"Dr. Synthetic One",chiefComplaints:"Intermittent headache",presentIllness:"Headache for three days.",generalExamination:"Alert and oriented.",heartExamination:"Regular rhythm.",lungsExamination:"Clear breath sounds.",abdomenExamination:"Soft, non-tender.",diagnosis:"Tension-type headache",treatmentPlan:"Hydration and review.",temperature:98.4,pulseRate:74,spo2:99,bpSystolic:120,bpDiastolic:80,followUpNotes:null,createdAt:"2025-11-18T10:00:00"},
       {id:602,patientId:9,visitNumber:2,visitDate:"2026-01-12",doctor:"Dr. Synthetic Two",chiefComplaints:"Headache improving",presentIllness:"Symptoms reduced since last visit.",generalExamination:"No acute distress.",heartExamination:"Regular rhythm.",lungsExamination:"Clear breath sounds.",abdomenExamination:"Soft, non-tender.",diagnosis:"Improving headache",treatmentPlan:"Continue current plan.",temperature:null,pulseRate:72,spo2:98,bpSystolic:118,bpDiastolic:null,followUpNotes:null,createdAt:"2026-01-12T10:00:00"},
       {id:603,patientId:9,visitNumber:3,visitDate:"2026-03-22",doctor:"Dr. Synthetic Three",chiefComplaints:"Routine review",presentIllness:"No new concerns reported.",generalExamination:"Stable on review.",heartExamination:"Regular rhythm.",lungsExamination:"Clear breath sounds.",abdomenExamination:"Soft, non-tender.",diagnosis:"Routine follow-up",treatmentPlan:"Continue observation.",temperature:98.6,pulseRate:76,spo2:99,bpSystolic:122,bpDiastolic:78,followUpNotes:null,createdAt:"2026-03-22T10:00:00"}
     ];
     window.patientRecordsFixture={calls:[],exports:[],downloads:[],visits,mismatchVisits:false,failVisits:false,delayVisits:false};
     window.fetch=(input,init)=>{
       const url=new URL(input,location.href),path=url.pathname;
       if(path==="/api/dashboard/stats") return Promise.resolve(Response.json({totalPatients:23,pendingFollowUps:2}));
       if(path==="/api/patients/export.csv"){
         window.patientRecordsFixture.exports.push({search:url.searchParams.get("search"),gender:url.searchParams.get("gender")});
         return Promise.resolve(new Response("id,fullName\\n9,Asha Patel",{headers:{"Content-Type":"text/csv"}}));
       }
       if(path==="/api/patients/paged"){
         const search=(url.searchParams.get("search")||"").toLowerCase();
         const gender=url.searchParams.get("gender");
         const page=Number(url.searchParams.get("page")||0),size=Number(url.searchParams.get("size")||10);
         window.patientRecordsFixture.calls.push({search,gender,page,size});
         const matching=patients.filter(patient=>
           (!gender||patient.gender===gender) &&
           (!search||[patient.fullName,String(patient.id),patient.phone||"",patient.email||"",patient.doctor||"",patient.gender||""].some(value=>value.toLowerCase().includes(search)))
         );
         return Promise.resolve(Response.json({content:matching.slice(page*size,(page+1)*size),totalElements:matching.length,totalPages:Math.ceil(matching.length/size),size,number:page,first:page===0,last:page>=Math.ceil(matching.length/size)-1}));
       }
       const patientMatch=path.match(/^\\/api\\/patients\\/(\\d+)$/);
       if(patientMatch) return Promise.resolve(patients.find(patient=>patient.id===Number(patientMatch[1]))
         ? Response.json(patients.find(patient=>patient.id===Number(patientMatch[1])))
         : Response.json({message:"Not found"},{status:404}));
       const visitsMatch=path.match(/^\\/api\\/patients\\/(\\d+)\\/visits$/);
       if(visitsMatch){
         const patientId=Number(visitsMatch[1]);
         if(window.patientRecordsFixture.failVisits){
           window.patientRecordsFixture.failVisits=false;
           return Promise.resolve(Response.json({message:"Synthetic visits unavailable"},{status:503}));
         }
         const response=window.patientRecordsFixture.visits.filter(visit=>visit.patientId===patientId).map(visit=>({...visit}));
         if(window.patientRecordsFixture.mismatchVisits&&response.length) response[0].patientId=10;
         if(window.patientRecordsFixture.delayVisits){
           window.patientRecordsFixture.delayVisits=false;
           return new Promise(resolve=>setTimeout(()=>resolve(Response.json(response)),450));
         }
         return Promise.resolve(Response.json(response));
       }
       if(path==="/api/patients/9/follow-ups") return Promise.resolve(Response.json([]));
       if(/^\\/api\\/patients\\/\\d+\\/follow-ups$/.test(path)) return Promise.resolve(Response.json([]));
       return base(input,init);
     };
   })()`);
   assert.ok(await tap('.app-sidebar button','Patient Records'));
   assert.ok(await wait('document.querySelector(".records-summary-card strong")?.textContent.trim()==="23" && document.querySelector(".records-table tbody tr")?.id==="patient-record-9"'));
   const historyVerification = process.env.GBK_VISIT_HISTORY_CHECK;
   if (historyVerification) {
     await evaluate(`(() => {
       const fixture = window.patientRecordsFixture;
       const details = { patientReportedComplaints: "Synthetic original complaint", consultationStatus: "SIGNED",
         checkoutStatus: "COMPLETE", assessment: "Synthetic assessment", doctorNotes: "Synthetic doctor notes",
         nurseName: "Fixture Nurse", nursingIntakePending: false, prescriptions: [], investigations: [] };
       const intake = { recordId: 701, revision: 2, recordedAt: "2026-03-22T10:30:00", signedAt: "2026-03-22T10:30:00",
         bpSystolic: 120, bpDiastolic: 80, pulseRate: 76, temperatureC: 37, respiratoryRate: 18, oxygenSaturation: 98,
         heightCm: 170, weightKg: 68, bmi: 23.53, nursingNotes: "Synthetic nursing note",
         medicationReconciliation: null, allergies: "Synthetic allergy note" };
       for (const visit of fixture.visits) {
         Object.assign(visit, {temperature:null,pulseRate:null,spo2:null,bpSystolic:null,bpDiastolic:null});
         if (${JSON.stringify(historyVerification)} === 'after') visit.clinicalHistory = {
           ...details, nursingIntake: visit.id === 603 ? intake : visit.id === 602
             ? {...intake, recordId: 702, pulseRate: 88, respiratoryRate: null, weightKg: null, temperatureC: null,
                 recordedAt: "2026-01-12T10:00:00", signedAt: "2026-01-12T10:00:00"} : null,
           prescriptions: visit.id === 603 ? [{id: 801, patientVisitId: 603, revision: 1, signedAt: "2026-03-22T11:00:00",
             notes: null, items: [{id: 802, medicineName: "Fixture medication", dosage: "Fixture dosage", route: "Fixture route",
               frequency: "Fixture frequency", duration: null, quantity: null, instructions: null, startDate: null}]}] : [],
           investigations: visit.id === 603 ? [{id: 803, patientVisitId: 603, name: "Fixture investigation",
             status: "COMPLETED", type: "LAB", indication: null}] : []
         };
       }
     })()`);
     await evaluate('document.querySelector(".records-history-button").click();true');
     assert.ok(await wait('Boolean(document.querySelector("#visit-record-603 .patient-visit-details-toggle"))'));
     await evaluate('document.querySelector("#visit-record-603 .patient-visit-details-toggle").click();true');
     if (historyVerification === "before") {
       assert.ok(await wait('document.querySelector("#patient-visit-details-603").textContent.includes("No vitals recorded for this visit")'));
       await view("visit-vitals-before", "#patient-visit-details-603");
       return;
     }
     assert.ok(await wait('document.querySelector("#patient-visit-details-603")?.textContent.includes("76 bpm")'));
     assert.ok(await evaluate('document.querySelector("#patient-visit-details-603").textContent.includes("Fixture Nurse") && document.querySelector("#patient-visit-details-603").textContent.includes("98.6 °F") && document.querySelector("#patient-visit-details-603").textContent.includes("Synthetic allergy note")'));
     await view("visit-vitals-after", "#patient-visit-details-603 .visit-clinical-history");
     assert.ok(await evaluate('document.querySelector("#patient-visit-details-603").textContent.includes("Fixture medication") && document.querySelector("#patient-visit-details-603").textContent.includes("Fixture investigation")'));
     await evaluate('document.querySelector("#visit-record-602 .patient-visit-details-toggle").click();true');
     assert.ok(await wait('document.querySelector("#patient-visit-details-602")?.textContent.includes("88 bpm") && document.querySelector("#patient-visit-details-602")?.textContent.includes("Not recorded") && !document.querySelector("#patient-visit-details-602")?.textContent.includes("76 bpm")'));
     await evaluate('document.querySelector("#visit-record-601 .patient-visit-details-toggle").click();true');
     assert.ok(await wait('document.querySelector("#patient-visit-details-601")?.textContent.includes("No vitals recorded for this visit")'));
     await evaluate('document.querySelector(".records-back-button").click();true');
     await evaluate('window.patientRecordsFixture.failVisits=true;document.querySelector(".records-history-button").click();true');
     assert.ok(await wait('document.querySelector(".patient-history-state-error")?.textContent.includes("503")'));
     await evaluate('document.querySelector(".patient-history-state-error button").click();true');
     assert.ok(await wait('Boolean(document.querySelector("#visit-record-603 .patient-visit-details-toggle"))'));
     await evaluate('document.querySelector("#visit-record-603 .patient-visit-details-toggle").click();true');
     assert.ok(await wait('document.querySelector("#patient-visit-details-603")?.textContent.includes("76 bpm")'));
     const persistedVisits = await evaluate("window.patientRecordsFixture.visits");
     await call("Page.addScriptToEvaluateOnNewDocument", {source: `(() => {
       const base = window.fetch;
       window.fetch = (input, init) => {
         const path = new URL(input, location.href).pathname;
         if (path === "/api/patients/paged") return Promise.resolve(Response.json({
           content: [{id:9, fullName:"Asha Patel", age:34, gender:"Female", phone:null, visitDate:"2024-12-01", doctor:"Fixture Doctor"}],
           totalElements:1, totalPages:1, size:10, number:0, first:true, last:true
         }));
         if (path === "/api/patients/9/visits") return Promise.resolve(Response.json(${JSON.stringify(persistedVisits)}));
         return base(input, init);
       };
     })();`});
     await call("Page.reload");
     assert.ok(await wait('Boolean(document.querySelector(".app-sidebar button"))'));
     assert.ok(await tap('.app-sidebar button','Patient Records'));
     assert.ok(await wait('Boolean(document.querySelector(".records-history-button"))'));
     await evaluate('document.querySelector(".records-history-button").click();true');
     assert.ok(await wait('Boolean(document.querySelector("#visit-record-603 .patient-visit-details-toggle"))'));
     await evaluate('document.querySelector("#visit-record-603 .patient-visit-details-toggle").click();true');
     assert.ok(await wait('document.querySelector("#patient-visit-details-603")?.textContent.includes("76 bpm")'));
     assert.ok(results.every(item => item.rendered && !item.overflow));
     writeFileSync(join(report, "history-verification.json"), JSON.stringify(results, null, 2));
     return;
   }
   assert.ok(await evaluate('document.querySelector(".records-list-heading")?.textContent.includes("1–10 of 23 matching patients") && document.querySelectorAll(".records-table tbody tr[id^=patient-record-]").length===10'));
   await evaluate(`(() => {
     URL.createObjectURL=()=>"blob:synthetic";
     URL.revokeObjectURL=()=>{};
     const originalClick=HTMLAnchorElement.prototype.click;
     HTMLAnchorElement.prototype.click=function(){
       if(this.download){window.patientRecordsFixture.downloads.push(this.download);return;}
       originalClick.call(this);
     };
     return true;
   })()`);
   await evaluate('document.querySelector(".column-visibility__trigger").click();true');
   await evaluate(`(() => {
     const option=[...document.querySelectorAll(".column-visibility__option")].find(label=>label.textContent.includes("Age"));
     option.querySelector("input").click();
   })()`);
   assert.ok(await wait('!document.querySelector(".records-table thead")?.textContent.includes("Age")'));
   await evaluate('document.querySelector(".column-visibility__trigger").click();true');
   await evaluate('document.querySelector(".column-visibility__trigger").click();true');
   await evaluate(`(() => {
     const option=[...document.querySelectorAll(".column-visibility__option")].find(label=>label.textContent.includes("Age"));
     option.querySelector("input").click();
   })()`);
   await evaluate('document.querySelector(".column-visibility__trigger").click();true');

   async function searchPatients(value){
     const previous=await evaluate('window.patientRecordsFixture.calls.length');
     await evaluate(`(() => {
       const input=document.querySelector('.records-search input');
       Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});
       input.dispatchEvent(new Event('input',{bubbles:true}));
     })()`);
     assert.ok(await wait(`window.patientRecordsFixture.calls.length>${previous} && window.patientRecordsFixture.calls.at(-1)?.search===${JSON.stringify(value.toLowerCase())}`),`Patient search request did not include ${value}`);
     assert.ok(await wait('document.querySelector(".table-wrapper")?.getAttribute("aria-busy")==="false"'));
   }
   async function selectPatients(selector,value){
     const previous=await evaluate('window.patientRecordsFixture.calls.length');
     await evaluate(`(() => {
       const control=document.querySelector(${JSON.stringify(selector)});
       Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(control,${JSON.stringify(value)});
       control.dispatchEvent(new Event('change',{bubbles:true}));
     })()`);
     assert.ok(await wait(`window.patientRecordsFixture.calls.length>${previous}`),`No server request after changing ${selector}`);
     assert.ok(await wait('document.querySelector(".table-wrapper")?.getAttribute("aria-busy")==="false"'));
   }

   await searchPatients("1002");
   assert.ok(await evaluate('document.querySelector(".records-list-heading")?.textContent.includes("1–1 of 1 matching patients") && document.querySelector(".records-table tbody tr")?.id==="patient-record-1002"'));
   await searchPatients("9000001002");
   assert.ok(await evaluate('document.querySelector(".records-table tbody tr")?.id==="patient-record-1002"'));
   await searchPatients("");
   await selectPatients(".records-filter select","Male");
   assert.ok(await evaluate('window.patientRecordsFixture.calls.at(-1)?.gender==="Male" && [...document.querySelectorAll(".records-table tbody td[data-label=Gender]")].every(cell=>cell.textContent.trim()==="Male")'));
   await selectPatients(".records-filter select","All");
   await selectPatients(".records-pagination-info select","20");
   assert.equal(await evaluate('window.patientRecordsFixture.calls.at(-1)?.size'),20);
   await evaluate('[...document.querySelectorAll(".records-page-button")].find(button=>button.textContent.trim()==="Next")?.click();true');
   assert.ok(await wait('window.patientRecordsFixture.calls.at(-1)?.page===1 && document.querySelector(".records-table tbody tr")?.id==="patient-record-1017"'));
   await evaluate('[...document.querySelectorAll(".records-page-button")].find(button=>button.textContent.trim()==="Previous")?.click();true');
   assert.ok(await wait('window.patientRecordsFixture.calls.at(-1)?.page===0'));
   await selectPatients(".records-pagination-info select","50");
   assert.ok(await evaluate('document.querySelectorAll(".records-table tbody tr[id^=patient-record-]").length===23 && document.querySelector(".records-list-heading")?.textContent.includes("1–23 of 23 matching patients")'));
   await selectPatients(".records-pagination-info select","10");
   await searchPatients("no matching patient");
   assert.ok(await evaluate('document.querySelector(".empty-records strong")?.textContent==="No matching patient records" && document.querySelector(".records-list-heading")?.textContent.includes("0 of 0 matching patients")'));
   await searchPatients("");
   await selectPatients(".records-pagination-info select","20");

   await searchPatients("Asha");
   await selectPatients(".records-filter select","Female");
   assert.ok(await evaluate('document.querySelectorAll(".records-table tbody tr[id^=patient-record-]").length===1 && document.querySelector(".records-table tbody tr")?.id==="patient-record-9"'));
   await evaluate('[...document.querySelectorAll(".records-primary-button")].find(button=>button.textContent.includes("Export CSV"))?.click();true');
   assert.ok(await wait('window.patientRecordsFixture.exports.length===1 && window.patientRecordsFixture.downloads.length===1'));
   assert.ok(await evaluate('window.patientRecordsFixture.exports[0].search==="Asha" && window.patientRecordsFixture.exports[0].gender==="Female" && window.patientRecordsFixture.downloads[0]==="gbk-healthcare-patients.csv"'));
   await evaluate('window.patientRecordsFixture.delayVisits=true;document.querySelector(".records-history-button").click();true');
   assert.ok(await wait('document.querySelector(".patient-history-state[role=status]")?.textContent.includes("Loading authorized visit history")'));
   assert.ok(await wait('document.querySelector(".patient-history-profile h1")?.textContent==="Asha Patel" && document.querySelector(".patient-history-section-heading")?.textContent.includes("3 visits")'));
   await evaluate('document.querySelector(".records-back-button").click();true');
   assert.ok(await wait('document.querySelector(".records-search input")?.value==="Asha" && document.querySelector(".records-filter select")?.value==="Female" && document.querySelector(".records-pagination-info select")?.value==="20"'));
   await evaluate('window.patientRecordsFixture.mismatchVisits=true;document.querySelector(".records-history-button").click();true');
   assert.ok(await wait('document.querySelector(".patient-history-state-error")?.textContent.includes("different patient")'));
   await evaluate('window.patientRecordsFixture.mismatchVisits=false;document.querySelector(".patient-history-state-error button").click();true');
   assert.ok(await wait('document.querySelector(".patient-history-profile h1")?.textContent==="Asha Patel" && document.querySelector(".patient-history-section-heading")?.textContent.includes("3 visits")'));
   assert.ok(await evaluate('document.querySelector(".patient-profile-facts")?.textContent.includes("Accessible visits") && document.querySelector(".patient-allergy-status")?.textContent.includes("Unavailable")'));
   assert.ok(await evaluate('[...document.querySelectorAll(".patient-visit-card h3")].map(node=>node.textContent.trim()).join("|")==="Visit #3|Visit #2|Visit #1"'));
   await view("doctor-patient-history-profile-timeline",".patient-history-panel");
   await evaluate('document.querySelector(".patient-visit-details-toggle").click();true');
   assert.ok(await wait('document.querySelector(".patient-visit-details")?.textContent.includes("Routine follow-up")'));
   await view("doctor-patient-history-expanded-visit",".patient-visit-details");
   assert.ok(await evaluate('document.querySelector(".patient-visit-details")?.textContent.includes("Recorded Vital Signs") && !document.querySelector(".patient-visit-details")?.textContent.includes("Synthetic original check-in complaint")'));
   await tap(".patient-history-tablist button","Vitals");
   assert.ok(await wait('Boolean(document.querySelector(".patient-vital-chart")) && document.querySelectorAll(".patient-vital-controls button").length===4'));
   assert.ok(await evaluate('document.querySelector(".patient-vital-table")?.textContent.includes("Not recorded") && document.querySelectorAll(".patient-vital-point").length===5'));
   await tap(".patient-vital-controls button","Temperature");
   assert.ok(await wait('document.querySelector(".patient-vital-chart")?.getAttribute("aria-label").includes("°F") && document.querySelector(".patient-vital-table")?.textContent.includes("98.4 °F") && document.querySelector(".patient-vital-table")?.textContent.includes("Not recorded")'));
   await tap(".patient-vital-controls button","Blood pressure");
   await view("doctor-patient-history-vitals",".patient-vital-trend");
   await tap(".patient-history-tablist button","Reports");
   assert.ok(await wait('document.querySelector(".patient-history-state-info")?.textContent.includes("does not provide saved investigation results or attachments")'));
   assert.ok(await evaluate('!document.querySelector(".patient-history-tablist")?.textContent.includes("Prescriptions") && document.querySelectorAll(".patient-report-item").length===3'));
   await evaluate('document.querySelector(".patient-report-item").open=true');
   await view("doctor-patient-history-reports",".patient-report-list");
   await evaluate('document.querySelector(".records-back-button").click();true');
   assert.ok(await wait('document.querySelector(".records-search input")?.value==="Asha" && document.querySelector(".records-filter select")?.value==="Female" && document.querySelector(".records-pagination-info select")?.value==="20"'));
   await evaluate('document.querySelector(".records-quiet-button")?.click();true');
   assert.ok(await wait('document.querySelector(".records-search input")?.value==="" && document.querySelector(".records-filter select")?.value==="All"'));
   await selectPatients(".records-pagination-info select","10");
   await evaluate('window.scrollTo(0,0);true');
   await view("doctor-patient-records-directory",".patient-records");
   const mobileView=results.find(result=>result.name==="doctor-patient-records-directory"&&result.device==="mobile");
   assert.ok(mobileView?.rendered&&!mobileView.overflow&&!mobileView.unlabelled,"Mobile patient records view failed layout checks.");
   assert.ok(results.every(row=>row.rendered&&!row.overflow&&!row.unlabelled),"A patient history viewport failed layout checks.");
   writeFileSync(join(report,"regression.json"),JSON.stringify({
     passed:["server-backed patient ID and mobile search with matching counts","server-backed gender filtering","10, 20 and 50 row pagination","empty search result state","server-filtered CSV export and column customization","selected patient identity, visit ordering and loading/error states","cross-patient visit response rejected and retryable","actual vitals, Fahrenheit display and missing values remain missing","reports tab exposes only the existing consent-based report flow","directory search, filter and page size preserved on return","desktop, tablet and mobile viewport overflow and button-label checks"],
     missing:["historical prescriptions, respiratory rate, weight, archived investigations and attachments are not exposed by existing authorized APIs"],
     viewportSizes:dims.map(([width,height])=>({width,height}))
   },null,2));
   console.log("Patient Records and supported history browser regressions passed; screenshots saved");
   return;
 }
 async function go(path){await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+path});}
 async function tap(selector,label){
   return evaluate(`(()=>{const node=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.replace(/[^a-zA-Z ]/g,'').trim()===${JSON.stringify(label)});if(node)node.click();return Boolean(node);})()`);
 }
 if(stage==='doctor-follow-ups-styling'){
   await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
   await go('/dashboard');
   assert.ok(await wait('Boolean(document.querySelector(".app-sidebar button"))'));
   assert.ok(await tap('.app-sidebar button','Followups'));
   assert.ok(await wait('Boolean(document.querySelector("#follow-up-filter")) && document.querySelector(".table-wrapper")?.getAttribute("aria-busy")!=="true"'));
   await evaluate(`(() => {
     const filter=document.querySelector("#follow-up-filter");
     Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(filter,"all");
     filter.dispatchEvent(new Event("change",{bubbles:true}));
   })()`);
   assert.ok(await wait('Boolean(document.querySelector(".records-table tbody tr[id^=follow-up-]"))'));
   assert.ok(await evaluate('Array.from(document.querySelector("#follow-up-filter").options).map(option=>option.value).join("|")==="upcoming|today|overdue|in_progress|completed|cancelled|missed|all"'));
   assert.ok(await evaluate('document.querySelector("td.follow-up-col--notes")?.textContent.includes("longer clinical scheduling notes")'));
   assert.ok(await evaluate('getComputedStyle(document.querySelector("td.follow-up-col--notes")).overflowWrap==="anywhere"'));
   assert.ok(await evaluate(`(() => {
     const heights=["#follow-up-filter",".records-retry-button",".column-visibility__trigger"]
       .map(selector=>Math.round(document.querySelector(selector).getBoundingClientRect().height));
     return Boolean(heights.every(height=>height===40) &&
       document.querySelector(".follow-up-filter-label svg") &&
       document.querySelector(".records-retry-button svg") &&
       document.querySelector(".column-visibility__trigger svg") &&
       document.querySelector(".follow-up-badge--scheduled") &&
       document.querySelector(".follow-up-overdue-indicator"));
   })()`));
   for(const [width,height,device] of dims){
     await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
     await pause(120);
     const measure=await evaluate(`(()=>({
       viewport:innerWidth,
       overflow:document.documentElement.scrollWidth>innerWidth,
       toolbar:[...document.querySelectorAll(".follow-up-toolbar > *")].map(node=>Math.round(node.getBoundingClientRect().height)),
       noteHeight:Math.round(document.querySelector("td.follow-up-col--notes").getBoundingClientRect().height),
       rowCount:document.querySelectorAll(".records-table tbody tr[id^=follow-up-]").length
     }))()`);
     results.push({name:"doctor-follow-ups-styling",device,rendered:true,...measure});
     const capture=await call('Page.captureScreenshot',{format:'png'});
     writeFileSync(join(report,'doctor-follow-ups-'+device+'.png'),Buffer.from(capture.data,'base64'));
   }
   assert.ok(results.find(item=>item.device==="mobile").noteHeight<150,"Long follow-up notes should wrap into readable lines on mobile.");
   await evaluate('document.querySelector(".records-retry-button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".records-table tbody tr[id^=follow-up-]"))'));
   writeFileSync(join(report,'follow-up-styling-regression.json'),JSON.stringify({
     passed:["all eight existing filter options remain available","synthetic follow-up renders in the selected All view","filter, Refresh and Columns controls use 40px sizing and icons","scheduled and overdue states remain text-labelled","long notes wrap readably on mobile","Refresh reloads the follow-up list"],
     viewportSizes:dims.map(([width,height])=>({width,height}))
   },null,2));
   assert.ok(results.every(item=>item.rendered&&!item.overflow&&item.rowCount===1));
   console.log("Doctor Follow-ups styling browser regressions passed; screenshots saved");
   return;
 }
 if(stage==='directory-after'){
   await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
   await go('/staff/login?fixtureSession=1');
   assert.ok(await wait('location.pathname==="/staff/dashboard"'));
   await go('/staff/dashboard?task=directory');
   assert.ok(await wait('document.querySelector(".staff-task-heading h1")?.textContent==="Patient Directory"'));
   await evaluate(`(() => {
     const base=window.fetch;
     const patients=[
       {patientId:42,fullName:"Asha Patel",age:34,gender:"Female",mobileNumber:"9000000042",registeredVisitDate:"2026-04-20"},
       {patientId:63,fullName:"Milan Rao",age:28,gender:"Male",mobileNumber:"9000000063",registeredVisitDate:"2026-05-11"},
       {patientId:84,fullName:"Zoya Khan",age:null,gender:null,mobileNumber:null,registeredVisitDate:null},
       ...Array.from({length:20},(_,index)=>({patientId:100+index,fullName:"Patient "+String(index+4).padStart(3,"0"),age:25+index,gender:index%2?"Female":"Male",mobileNumber:"9000000"+String(100+index),registeredVisitDate:"2026-03-"+String((index%28)+1).padStart(2,"0")}))
     ];
     window.directoryFixture={calls:[],failNext:false,delayNext:false,writes:[]};
     window.fetch=(input,init)=>{
       const url=new URL(input,location.href),path=url.pathname;
       if(path==="/api/reception/patients/42/scheduled-follow-ups") return Promise.resolve(Response.json([{followUpId:51,followUpDate:"2026-12-09"}]));
       if(path==="/api/reception/check-ins"){window.directoryFixture.writes.push(path);return Promise.resolve(Response.json({patientId:42,patientName:"Asha Patel",visitId:77,visitNumber:1,encounterType:"NEW",assignedDoctorId:8,assignedDoctorName:"Fixture Doctor",visitDate:"2026-12-06",emergencyPriority:false,sourceFollowUpId:null,nursingQueueStatus:"WAITING"},{status:201}));}
       if(path!=="/api/reception/patients/directory") return base(input,init);
       const query=url.searchParams.get("query")||"",page=Number(url.searchParams.get("page")),size=Number(url.searchParams.get("size"));
       const sort=url.searchParams.get("sort"),direction=url.searchParams.get("direction");
       window.directoryFixture.calls.push({query,page,size,sort,direction});
       if(window.directoryFixture.failNext){window.directoryFixture.failNext=false;return Promise.resolve(Response.json({message:"Synthetic directory unavailable"},{status:503}));}
       const filtered=patients.filter(patient=>!query||[String(patient.patientId),patient.fullName,patient.mobileNumber||""].some(value=>value.toLowerCase().includes(query.toLowerCase())));
       filtered.sort((left,right)=>{
         const a=left[sort]??"",b=right[sort]??"";
         const result=typeof a==="number"&&typeof b==="number"?a-b:String(a).localeCompare(String(b));
         return direction==="desc"?-result:result;
       });
       const response={records:filtered.slice(page*size,(page+1)*size),totalRegistered:234,totalElements:filtered.length,totalPages:Math.ceil(filtered.length/size),page};
       if(window.directoryFixture.delayNext){window.directoryFixture.delayNext=false;return new Promise(resolve=>setTimeout(()=>resolve(Response.json(response)),650));}
       return Promise.resolve(Response.json(response));
     };
   })()`);

   async function searchFor(query){
     const previous=await evaluate('window.directoryFixture.calls.length');
     await evaluate(`(() => {
       const input=document.querySelector("#reception-directory-search");
       Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,${JSON.stringify(query)});
       input.dispatchEvent(new Event("input",{bubbles:true}));
       input.form.requestSubmit();
     })()`);
     assert.ok(await wait(`window.directoryFixture.calls.length>${previous} && window.directoryFixture.calls.at(-1)?.query===${JSON.stringify(query)}`),`Search request did not include ${query}`);
   }
   async function selectAndWait(selector,value){
     const previous=await evaluate('window.directoryFixture.calls.length');
     await evaluate(`(() => {
       const select=document.querySelector(${JSON.stringify(selector)});
       Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(select,${JSON.stringify(value)});
       select.dispatchEvent(new Event("change",{bubbles:true}));
     })()`);
     assert.ok(await wait(`window.directoryFixture.calls.length>${previous}`),`No server request after changing ${selector}`);
     assert.ok(await wait("document.querySelector('.reception-directory-panel')?.getAttribute('aria-busy')==='false'"));
   }
   async function lastDirectoryCall(){return evaluate('window.directoryFixture.calls.at(-1)');}

   assert.ok(await wait('Boolean(window.directoryFixture)'));
   await searchFor("");
   assert.ok(await wait("document.querySelector('.reception-directory-panel')?.getAttribute('aria-busy')==='false'"));
   assert.ok(await evaluate('document.querySelector(".reception-directory-total-value")?.textContent.trim()==="234" && document.querySelector(".reception-directory-match-count")?.textContent.includes("23 matching patients")'));

   for(const query of ["Asha Patel","42","9000000042"]){
     await searchFor(query);
     assert.ok(await wait('document.querySelector(".reception-directory-panel")?.getAttribute("aria-busy")==="false" && document.querySelector(".reception-directory-patient")?.textContent.includes("Asha Patel")'));
     assert.equal((await lastDirectoryCall()).query,query);
   }
   await searchFor("");
   await selectAndWait("#reception-directory-sort","fullName");
   await selectAndWait("#reception-directory-direction","asc");
   assert.equal((await lastDirectoryCall()).direction,"asc");
   assert.ok(await evaluate("document.querySelector('.reception-directory-table thead th[aria-sort=ascending]')?.textContent==='Patient' && document.querySelector('.reception-directory-patient strong')?.textContent==='Asha Patel'"));
   await selectAndWait("#reception-directory-direction","desc");
   assert.equal((await lastDirectoryCall()).direction,"desc");
   assert.ok(await evaluate("document.querySelector('.reception-directory-patient strong')?.textContent==='Zoya Khan'"));

   await selectAndWait(".records-pagination-info select","10");
   assert.equal((await lastDirectoryCall()).size,10);
   assert.equal((await lastDirectoryCall()).page,0);
   await evaluate('document.querySelector(".records-pagination-controls button:last-child").click()');
   assert.ok(await wait("window.directoryFixture.calls.at(-1)?.page===1 && document.querySelector('.reception-directory-panel')?.getAttribute('aria-busy')==='false'"));
   assert.equal((await lastDirectoryCall()).page,1);
   await selectAndWait(".records-pagination-info select","50");
   assert.equal((await lastDirectoryCall()).size,50);
   assert.equal((await lastDirectoryCall()).page,0);
   assert.ok(await evaluate('document.querySelector(".records-pagination-info").textContent.includes("23 matching patients")'));

   await searchFor("no matching patient");
   assert.ok(await wait('document.querySelector(".reception-empty")?.textContent.includes("No patients match your search.")'));
   assert.ok(await evaluate('document.querySelector(".reception-directory-match-count")?.textContent.includes("0 matching patients") && document.querySelector(".reception-directory-total-value")?.textContent.trim()==="234"'));
   await evaluate('window.directoryFixture.delayNext=true');
   await searchFor("Asha Patel");
   assert.ok(await evaluate('document.querySelector(".reception-directory-panel")?.getAttribute("aria-busy")==="true" && document.querySelector(".reception-directory-match-count")?.textContent.includes("Loading")'));
   assert.ok(await wait('document.querySelector(".reception-directory-panel")?.getAttribute("aria-busy")==="false" && document.querySelector(".reception-directory-patient strong")?.textContent==="Asha Patel"'));

   await evaluate('window.directoryFixture.failNext=true');
   await searchFor("Asha Patel");
   assert.ok(await wait('document.querySelector(".reception-directory-error [role=alert]")?.textContent.includes("Synthetic directory unavailable")'));
   assert.ok(await evaluate('document.querySelector(".reception-directory-total-value")?.textContent.trim()==="Unavailable" && !document.querySelector(".reception-directory-match-count")?.textContent.includes("0 matching")'));
   await evaluate('document.querySelector(".reception-directory-error button").click()');
   assert.ok(await wait('document.querySelector(".reception-directory-panel")?.getAttribute("aria-busy")==="false" && document.querySelector(".reception-directory-patient strong")?.textContent==="Asha Patel"'));
   await searchFor("42");
   assert.ok(await wait("document.querySelector('.reception-directory-panel')?.getAttribute('aria-busy')==='false'"));
   await evaluate('document.querySelector(".reception-directory-actions button").click()');
   assert.ok(await wait('Boolean(document.querySelector("dialog.reception-drawer[open]"))'));
   assert.ok(await evaluate('document.querySelector(".reception-drawer h2")?.textContent==="Check in Asha Patel" && document.querySelector(".reception-existing-patient").textContent.includes("9000000042") && !document.querySelector(".reception-drawer input[name=fullName]")'));
   assert.ok(await evaluate('Boolean(document.querySelector(".reception-drawer textarea[name=patientReportedComplaints]")) && Boolean(document.querySelector(".reception-drawer select[name=doctorId] option[value=\\"8\\"]"))'));
   await evaluate(`(() => {
     const select=document.querySelector(".reception-drawer select[name=visitType]");
     Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(select,"FOLLOW_UP");
     select.dispatchEvent(new Event("change",{bubbles:true}));
   })()`);
   assert.ok(await wait('Boolean(document.querySelector(".reception-drawer select[name=followUpId] option[value=\\"51\\"]"))'));
   assert.ok(await evaluate('Boolean(document.querySelector(".reception-drawer input[type=checkbox]"))'));
   await evaluate(`(() => {
     const input=document.querySelector(".reception-drawer textarea[name=patientReportedComplaints]");
     Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(input,"Synthetic unsaved concern");
     input.dispatchEvent(new Event("input",{bubbles:true}));
   })()`);
   assert.ok(await evaluate('!Object.values(sessionStorage).join("|").includes("Synthetic unsaved concern") && !Object.values(localStorage).join("|").includes("Synthetic unsaved concern")'));
   assert.ok(await tap(".staff-task-sidebar nav a","Overview"));
   assert.ok(await wait("document.querySelector('.reception-drawer[open]') && document.querySelector('.staff-task-heading h1')?.textContent==='Patient Directory'"));
   assert.ok(await evaluate('window.directoryFixture.writes.length===0 && location.search.includes("task=directory")'));
   await evaluate('document.querySelector(".reception-drawer-close").click()');
   assert.ok(await tap(".reception-form-actions button","Discard changes"));
   assert.ok(await wait("!document.querySelector('.reception-drawer[open]')"));

   await searchFor("");
   await selectAndWait("#reception-directory-sort","registeredVisitDate");
   await selectAndWait("#reception-directory-direction","desc");
   await selectAndWait(".records-pagination-info select","20");
   await evaluate('document.querySelector("#reception-directory-search").focus()');
   await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
   await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
   assert.ok(await evaluate("document.activeElement?.matches('.reception-directory-search button') && getComputedStyle(document.activeElement).outlineWidth!=='0px'"));
   await evaluate('document.activeElement.blur()');
   await view('patient-directory','.reception-directory-table');
   const directoryViews=results.filter(item=>item.name==="patient-directory");
   assert.equal(directoryViews.length,5);
   assert.ok(directoryViews.every(item=>item.rendered&&!item.overflow&&!item.unlabelled));
   writeFileSync(join(report,'directory-regression.json'),JSON.stringify({
     passed:["search by name, patient ID and mobile","server sorting ascending and descending","server pagination and 10/20/50 page sizes","server totals and matching counts","empty, loading, error and retry states","shared drawer patient selection and read-only demographics","complaint, Doctor, follow-up and emergency controls","complaint text remains out of browser storage","unsaved check-in navigation protection","Reception role gating","visible keyboard focus"],
     viewportSizes:dims.map(([width,height])=>({width,height}))
   },null,2));
   await go('/staff/dashboard?task=directory&fixtureRole=nurse');
   assert.ok(await wait("document.querySelector('.staff-task-heading h1')?.textContent==='Overview' && ![...document.querySelectorAll('.staff-task-sidebar nav a')].some(link=>link.getAttribute('aria-label')==='Patient Directory')"));
   assert.ok(await evaluate('!document.querySelector("#reception-directory-search")'));
   console.log("Patient Directory browser regressions passed; after screenshots saved");
   return;
 }
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 if(stage!=='visit-details'){
 await go('/');await view('portal-selection','.portal-selection');
 for(const [name,path] of [['doctor-login','/doctor/login'],['staff-login','/staff/login'],['admin-login','/admin/login']]){
   await go(path);await view(name,'.unified-auth-page');
 }
 await go('/dashboard');await view('doctor-dashboard','.dashboard');
 for(const [name,label,selector] of [['doctor-records','Patient Records','.patient-records'],['doctor-follow-ups','Followups','#follow-up-filter'],['doctor-consultation','Consultations','.doctor-opd']]){
   const found=await tap('.app-sidebar button',label); if(!found){results.push({name,rendered:false,why:'navigation'});continue;}
   if(name==='doctor-consultation' && stage==='doctor-portal') await view('doctor-active-queue','.doctor-opd-queue');
   if(name==='doctor-consultation' && await wait('Boolean(document.querySelector(".doctor-opd .open-workspace"))')) await evaluate('document.querySelector(".doctor-opd .open-workspace").click();true');
   await view(name,selector);
   if (name==="doctor-records" && await tap(".patient-records button","View History")) {
     await view("doctor-patient-history",".patient-history-panel");
   }
 }
 }
 if(stage==='doctor-portal'){
   assert.ok(await evaluate('document.querySelectorAll(".app-sidebar .sidebar-link").length===4 && !document.querySelector(".app-sidebar")?.textContent.includes("Register Patient")'));
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-context-bar"))'));
   assert.ok(await wait('document.querySelector(".doctor-reported-complaints p")?.textContent==="Synthetic original check-in complaint for visit 21."'));
   assert.ok(await evaluate('document.querySelector("textarea[name=chiefComplaints]")?.value==="Synthetic clinician-presenting complaint." && !document.querySelector("textarea[name=chiefComplaints]")?.readOnly'));
   await view("doctor-patient-reported-complaints",".doctor-opd-workspace");
   await evaluate(`(() => {
     const field=document.querySelector("textarea[name=chiefComplaints]");
     Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(field,"Synthetic saved presenting complaint.");
     field.dispatchEvent(new Event("input",{bubbles:true}));
     [...document.querySelectorAll(".doctor-opd-form-actions button")].find(button=>button.textContent.trim()==="Save draft").click();
   })()`);
   assert.ok(await wait('document.querySelector(".doctor-draft-status")?.textContent.includes("Draft saved")'));
   assert.ok(await evaluate('document.querySelector(".doctor-reported-complaints p")?.textContent==="Synthetic original check-in complaint for visit 21." && window.fixture.writes.some(write=>write.path==="/api/doctor-opd/queue/1/consultation" && write.body.chiefComplaints==="Synthetic saved presenting complaint." && !Object.hasOwn(write.body,"patientReportedComplaints"))'));
   await evaluate('document.querySelector(".doctor-opd-form-actions button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate('document.querySelector(".doctor-opd-queue-list button").click();true');
   assert.ok(await wait('document.querySelector(".doctor-reported-complaints p")?.textContent==="Synthetic original check-in complaint for visit 21." && document.querySelector("textarea[name=chiefComplaints]")?.value==="Synthetic saved presenting complaint."'));
   await evaluate('document.querySelector(".doctor-opd-form-actions button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate('document.querySelectorAll(".doctor-opd-queue-list button")[1].click();true');
   assert.ok(await wait('document.querySelector(".doctor-reported-complaints p")?.textContent==="Synthetic original check-in complaint for visit 22."'));
   assert.ok(await evaluate('!document.querySelector(".doctor-patient-context")?.textContent.includes("visit 21")'));
   await evaluate('document.querySelector(".doctor-opd-form-actions button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate('document.querySelector(".doctor-opd-queue-list button").click();true');
   assert.ok(await wait('document.querySelector(".doctor-reported-complaints p")?.textContent==="Synthetic original check-in complaint for visit 21."'));
   await view("doctor-clinical-notes",".doctor-opd-form-grid textarea");
   await evaluate(`(() => {
     const field=document.querySelector(".doctor-opd-form-grid textarea");
     Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(field,"Synthetic draft text");
     field.dispatchEvent(new Event("input",{bubbles:true}));
   })()`);
   assert.ok(await wait('Boolean(document.querySelector(".workspace-draft-state"))'));
   await evaluate('document.querySelectorAll(".doctor-opd-context-bar nav button")[1].click();true');
   await view("doctor-nursing-history",".workspace-clinical-context:not([hidden])");
   await evaluate('document.querySelectorAll(".doctor-opd-context-bar nav button")[2].click();true');
   await view("doctor-prescription-editor",".clinical-order-form");
   assert.ok(await tap(".clinical-orders-tabs button","Investigations"));
   await view("doctor-investigations",".clinical-orders-content:not([hidden])");
   assert.ok(await tap(".clinical-orders-tabs button","Referrals"));
   await view("doctor-referrals",".clinical-orders-content:not([hidden])");
   await evaluate('document.querySelectorAll(".doctor-opd-context-bar nav button")[0].click();true');
   assert.ok(await evaluate('document.querySelector(".doctor-opd-form-grid textarea").value==="Synthetic draft text"'));
   await evaluate(`(() => {
     const base=window.fetch;
     let signed=false, failedRefresh=false;
     window.confirm=()=>true;
     window.fetch=(input,init)=>{
       const path=new URL(input,location.href).pathname;
       if(path==="/api/doctor-opd/queue/1/sign" && init?.method==="POST"){
         signed=true;
         window.fixture.doctorQueue[0].status="CONSULTATION_SIGNED";
         return Promise.resolve(Response.json({...window.fixture.consultations[1],consultationStatus:"SIGNED",checkoutStatus:"PENDING",signedAt:"2026-12-05T12:00:00"}));
       }
       if(signed && !failedRefresh && path==="/api/doctor-opd/queue"){failedRefresh=true;return Promise.resolve(Response.json({message:"Fixture refresh unavailable"},{status:503}));}
       return base(input,init);
     };
     const diagnosis=[...document.querySelectorAll(".doctor-opd-form-grid label")].find(label=>label.textContent.includes("Diagnosis")).querySelector("textarea");
     Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(diagnosis,"Synthetic diagnosis text");
     diagnosis.dispatchEvent(new Event("input",{bubbles:true}));
   })()`);
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-form-actions .button-primary:not([disabled])"))'));
   await evaluate('document.querySelector(".doctor-opd-form-actions .button-primary").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".consultation-dialog--review .button-primary:not([disabled])"))'));
   await evaluate('document.querySelector(".consultation-dialog--review .button-primary").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-signed-grid")) && document.querySelector(".doctor-opd-error")?.textContent.includes("could not refresh")'));
   assert.ok(await evaluate('!document.querySelector(".doctor-patient-status button")'));
   assert.ok(await evaluate('document.querySelector(".doctor-reported-complaints p")?.textContent==="Synthetic original check-in complaint for visit 21." && window.fixture.writes.some(write=>write.path==="/api/doctor-opd/queue/1/consultation" && write.body.chiefComplaints==="Synthetic draft text" && !Object.hasOwn(write.body,"patientReportedComplaints"))'));
   await evaluate('document.querySelector(".doctor-opd-form-actions button").click();true');
   await evaluate('[...document.querySelectorAll(".doctor-queue-toolbar button")].find(button=>button.textContent.trim()==="Refresh")?.click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate(`(() => {
     const filter=document.querySelector(".doctor-queue-toolbar select");
     filter.value="CONSULTATION_SIGNED";filter.dispatchEvent(new Event("change",{bubbles:true}));
   })()`);
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate('document.querySelector(".doctor-opd-queue-list button").click();true');
   assert.ok(await wait('document.querySelector(".doctor-reported-complaints p")?.textContent==="Synthetic original check-in complaint for visit 21." && document.querySelector("textarea[name=chiefComplaints]")?.value==="Synthetic draft text"'));
   await evaluate('document.querySelector(".doctor-opd-form-actions button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await go("/dashboard?section=consultation-queue");
   assert.ok(await wait('Boolean(document.querySelector(".doctor-queue-toolbar select"))'));
   await evaluate(`(() => {
     const filter=document.querySelector(".doctor-queue-toolbar select");
     filter.value="CONSULTATION_SIGNED";filter.dispatchEvent(new Event("change",{bubbles:true}));
   })()`);
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   assert.ok(await evaluate('document.querySelector(".doctor-opd-queue-list tbody td[data-label=Waiting]")?.textContent.trim() === "\u2014"'));
   assert.ok(await tap(".doctor-opd-queue-list button","View consultation"));
   await view("doctor-signed-consultation",".doctor-opd-signed-grid");
   assert.ok(await evaluate('document.querySelector(".doctor-patient-context")?.textContent.includes("Not recorded")'));
   await evaluate('document.querySelector(".doctor-opd-form-actions button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate('window.fixture.consultations[7].patientReportedComplaints="   ";document.querySelector(".doctor-opd-queue-list button").click();true');
   assert.ok(await wait('document.querySelector(".doctor-patient-context")?.textContent.includes("Not recorded")'));
   await evaluate('document.querySelector(".doctor-opd-form-actions button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate('delete window.fixture.consultations[7].patientReportedComplaints;document.querySelector(".doctor-opd-queue-list button").click();true');
   assert.ok(await wait('document.querySelector(".doctor-patient-context")?.textContent.includes("Patient-reported complaints unavailable.")'));
   await evaluate('document.querySelector(".doctor-opd-form-actions button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate('window.fixture.failedConsultationQueueId=7;document.querySelector(".doctor-opd-queue-list button").click();true');
   assert.ok(await wait('document.querySelector(".doctor-patient-context")?.textContent.includes("Patient-reported complaints unavailable.") && document.querySelector(".doctor-opd-error")?.textContent.includes("Synthetic consultation unavailable")'));
   await evaluate('window.fixture.failedConsultationQueueId=null;document.querySelector(".doctor-opd-form-actions button").click();true');
   assert.ok(await wait('Boolean(document.querySelector(".doctor-opd-queue-list"))'));
   await evaluate(`(() => {
     const filter=document.querySelector(".doctor-queue-toolbar select");
     filter.value="active";filter.dispatchEvent(new Event("change",{bubbles:true}));
     return true;
   })()`);
   assert.ok(await wait('document.querySelector(".doctor-opd-queue-list tbody tr:nth-child(2)")?.textContent.includes("Second consultation")'));
   await evaluate('document.querySelectorAll(".doctor-opd-queue-list button")[1].click();true');
   assert.ok(await wait('document.querySelector(".doctor-reported-complaints p")?.textContent==="Synthetic original check-in complaint for visit 22."'));
   assert.ok(await evaluate('!document.querySelector(".doctor-patient-context")?.textContent.includes("visit 21")'));
   for(const [state,selector] of [["empty",".consultation-preview dl"],["error",".consultation-preview [role=alert]"],["loading",".consultation-preview [role=status]"]]){
     await go("/dashboard?queueState="+state);
     await view("doctor-queue-"+state,selector);
   }
   await go("/dashboard?section=consultation-queue&queueState=empty");
   await view("doctor-empty-consultation-queue",".doctor-opd-queue .doctor-opd-state:not([role])");
   assert.ok(results.every(row=>row.rendered&&!row.overflow&&!row.unlabelled&&(!row.hasError||row.name==="doctor-queue-error")));
   writeFileSync(join(report,"audit.json"),JSON.stringify(results,null,2));
   writeFileSync(join(report,"regression.json"),JSON.stringify({passed:["four primary Doctor destinations","unsaved draft survives section switching","synthetic signing remains signed after queue refresh failure","signed queue rows omit waiting time"]},null,2));
   console.log("Doctor portal browser verified "+results.length+" viewport captures and draft/status navigation");
   return;
 }
 await go('/dashboard');
 assert.ok(await wait('Boolean(document.querySelector(".stat-action[aria-label*=Visits]"))'));
 await evaluate('document.querySelector(".stat-action[aria-label*=Visits]").click();true');
 await view('doctor-todays-visits','#todays-visits-title');
 assert.ok(await wait('document.querySelectorAll(".directory-link").length === 2'));
 await evaluate(`(() => {
   const base=window.fetch;
   window.fetch=(input,init)=>{
     const path=new URL(input,location.href).pathname;
     if(path==="/api/visits/25") return new Promise(resolve=>{window.completeOldVisit=()=>resolve(Response.json({id:25,patientId:5,visitDate:"2026-12-05"}));});
     if(path==="/api/visits/26") return Promise.resolve(Response.json({id:26,patientId:6,visitDate:"2026-12-05"}));
     return base(input,init);
   };
   const controls=document.querySelectorAll(".directory-link");
   controls[0].click();
   controls[1].click();
   return true;
 })()`);
 assert.ok(await wait('document.querySelector(".visit-details-card h3")?.textContent === "Second visit fixture"'));
 await evaluate('window.completeOldVisit();true');
 await pause(150);
 assert.ok(await evaluate('document.querySelector(".visit-details-card h3")?.textContent === "Second visit fixture"'));
 assert.ok(await evaluate('document.querySelector(".visit-details-card p")?.textContent.includes("Patient 6")'));
 await evaluate(`(() => {
   const base=window.fetch;
   window.fetch=(input,init)=>{
     const path=new URL(input,location.href).pathname;
     if(path==="/api/visits/25") return Promise.resolve(Response.json({id:25,patientId:999,visitDate:"2026-12-05"}));
     if(path==="/api/visits/26") return Promise.resolve(Response.json({status:404},{status:404}));
     return base(input,init);
   };
   document.querySelectorAll(".directory-link")[0].click();
   return true;
 })()`);
 assert.ok(await wait('document.querySelector(".directory-error")?.textContent.includes("different visit") && !document.querySelector(".visit-details-card")'));
 await evaluate('document.querySelectorAll(".directory-link")[1].click();true');
 assert.ok(await wait('document.querySelector(".directory-error")?.textContent.includes("HTTP 404") && !document.querySelector(".visit-details-card")'));
 writeFileSync(join(report,'visit-detail-regression.json'),JSON.stringify({passed:["visit ID selects the matching row and patient ID","name comes from the selected row when omitted from the detail response","incomplete clinical details render","late visit response preserves current patient selection","mismatched patient ID is rejected","404 remains visible"]},null,2));
 if(stage==='visit-details'){
   console.log("Visit detail regressions passed");
   return;
 }
 for(const [state,selector] of [["empty",".consultation-preview dl"],["error",".consultation-preview [role=alert]"],["loading",".consultation-preview [role=status]"]]){
   await go("/dashboard?queueState="+state);
   await view("doctor-queue-"+state,selector);
 }
 for(const [login,dashboard] of [["/doctor/login","/dashboard"],["/staff/login","/staff/dashboard"],["/admin/login","/admin/dashboard"]]){
   await go(login+"?fixtureSession=1");
   assert.ok(await wait("location.pathname==="+JSON.stringify(dashboard)));
 }
 await go('/staff/dashboard?task=opd-queue');
 await view('opd-patient-flow','.opd-queue-workspace');
 await view('opd-patient-flow-board','.opd-queue-board');
 assert.ok(await tap('.opd-queue-switch button','Table'));
 await view('opd-patient-flow-table','.opd-queue-table');
 assert.ok(await tap('.opd-queue-switch button','Board'));
 if(await tap(".opd-queue-stage[data-stage=intake] .opd-queue-action","Open intake")){
   await view("opd-patient-intake",".nursing-intake-panel");
 }
 if(await tap('.staff-task-sidebar nav a','Billing  Checkout')) await view('checkout','.billing-workspace');
 if(await tap('.staff-task-sidebar nav a','Overview')){
   await view('staff-overview','.staff-overview');
   assert.ok(await tap('.staff-overview-switch button','Table'));
   await view('staff-overview-table','.staff-overview-table');
   await go('/staff/dashboard?staffOverviewState=empty');
   await view('staff-overview-empty','.staff-overview');
   await go('/staff/dashboard?staffOverviewState=error');
   await view('staff-overview-error','.staff-overview');
   await go('/staff/dashboard?staffOverviewState=restricted');
   await view('staff-overview-restricted','.staff-overview');
   await go('/staff/dashboard?fixtureRole=nurse');
   await view('staff-overview-nurse-only','.staff-overview');
   await go('/staff/dashboard');
   await view('staff-overview','.staff-overview');
   assert.ok(await tap('.staff-overview a','Checkin'));
   await view('reception-check-in','.reception-check-in');
   if(await tap('.reception-workspace button','New patient')){
     assert.ok(await wait('Boolean(document.activeElement?.closest("dialog.reception-drawer[open]"))'));
     for (let i=0;i<12;i++) {
       await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
       await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
       assert.ok(await evaluate('Boolean(document.activeElement?.closest("dialog.reception-drawer[open]"))'));
     }
     await view('reception-registration-drawer','dialog.reception-drawer[open]');
     await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
     await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
     assert.ok(await wait('!document.querySelector("dialog.reception-drawer[open]") && document.activeElement?.textContent.includes("New patient")'));
     writeFileSync(join(report,'drawer-keyboard-regression.json'),JSON.stringify({passed:["focus enters drawer","Tab remains within drawer","Escape restores focus to New patient"]},null,2));
   }
   if(await tap('.staff-task-sidebar nav a','Patient Directory')) await view('patient-directory','.reception-directory-table');
   if(await tap('.staff-task-sidebar nav a','Followups')) await view('reception-follow-ups','.reception-follow-up-lifecycle');
 }
 for(const [name,part,selector] of [['admin-overview','','.admin-overview'],['admin-approvals','approvals','.management-page'],['admin-doctors','doctors','.management-page'],['admin-history','history','.management-page'],['admin-staff','staff','.admin-staff-table'],['admin-billing','billing','.admin-billing']]){
   await go('/admin/dashboard'+(part?'?section='+part:''));
   await view(name,selector);
   if (name==="doctor-records" && await tap(".patient-records button","View History")) {
     await view("doctor-patient-history",".patient-history-panel");
   }
 }
 await go("/admin/dashboard");
 assert.ok(await wait('Boolean(document.querySelector(".admin-navigation"))'));
 assert.ok(await tap(".admin-navigation button","Staff management"));
 assert.ok(await wait('location.search.includes("section=staff") && Boolean(document.querySelector(".admin-staff-page"))'));
 await evaluate("history.back();true");
 assert.ok(await wait('location.search==="" && Boolean(document.querySelector(".admin-overview"))'));
 await evaluate("history.forward();true");
 assert.ok(await wait('location.search.includes("section=staff") && Boolean(document.querySelector(".admin-staff-page"))'));
 writeFileSync(join(report,"portal-route-regression.json"),JSON.stringify({passed:["verified sessions leave login routes","Admin back and forward restore the rendered section"]},null,2));
 await go('/admin/dashboard?section=billing');
 assert.ok(await wait('Boolean(document.querySelector(".admin-billing form button:not([disabled])"))'));
 await evaluate(`(() => {
   const base = window.fetch;
   let posts = 0;
   let failRefresh = false;
   window.fetch = (input, init) => {
     const path = new URL(input, location.href).pathname;
     if (path === "/api/admin/billing/services" && init?.method === "POST") {
       posts++;
       window.mockBillingPosts = posts;
       failRefresh = true;
       return Promise.resolve(Response.json({id: 8}));
     }
     if (path === "/api/admin/billing/services" && failRefresh) {
       failRefresh = false;
       return Promise.resolve(Response.json({message:"Fixture refresh failure"},{status:503}));
     }
     return base(input, init);
   };
   const form = document.querySelector(".admin-billing form");
   form.elements.code.value = "FIXTURE";
   form.elements.name.value = "Synthetic service";
   form.requestSubmit();
   form.requestSubmit();
   return true;
 })()`);
 assert.ok(await wait('document.querySelector(".admin-billing-error")?.textContent.includes("Could not refresh")'));
 assert.ok(await evaluate('document.querySelector(".admin-billing-success").textContent.includes("Service added") && window.mockBillingPosts === 1 && document.querySelector(".admin-billing form button").disabled && document.querySelector(".admin-billing form").elements.code.value === ""'));
 assert.ok(await tap('.admin-billing header button','Refresh'));
 assert.ok(await wait('Boolean(document.querySelector(".admin-billing form button:not([disabled])")) && !document.querySelector(".admin-billing-error")'));
 await go('/admin/dashboard?section=billing');
 assert.ok(await wait('Boolean(document.querySelector(".admin-billing form button:not([disabled])"))'));
 await evaluate(`(() => {
   const base = window.fetch;
   window.fetch = (input, init) => new URL(input, location.href).pathname === "/api/admin/billing/services" && init?.method === "POST"
     ? Promise.resolve(Response.json({message:"Fixture rejected"},{status:400})) : base(input, init);
   const form = document.querySelector(".admin-billing form");
   form.elements.code.value = "FIXTURE";
   form.elements.name.value = "Synthetic service";
   form.requestSubmit();
   return true;
 })()`);
 assert.ok(await wait('document.querySelector(".admin-billing-error")?.textContent.includes("Fixture rejected")'));
 assert.ok(await evaluate('!document.querySelector(".admin-billing-success") && document.querySelector(".admin-billing form").elements.code.value === "FIXTURE"'));
 writeFileSync(join(report,'billing-regression.json'),JSON.stringify({passed:["duplicate submission","successful mutation followed by failed refresh","manual refresh recovery","rejected mutation retains form"]},null,2));
 writeFileSync(join(report,'audit.json'),JSON.stringify(results,null,2));
 console.log(JSON.stringify({report,views:results.length,problems:results.filter(r=>!r.rendered||r.overflow||r.unlabelled||(r.hasError&&r.name!=='doctor-queue-error'))}));
 }finally{clearTimeout(timeout);browser.kill();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
