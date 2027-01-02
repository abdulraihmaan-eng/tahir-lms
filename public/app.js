'use strict';
const $=s=>document.querySelector(s), app=$('#app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const qesc=s=>esc(s).replace(/__([^_]+)__/g,'<u>$1</u>').replace(/\[u\]([^[]+)\[\/u\]/gi,'<u>$1</u>');
let ME=null, TAB='home', SETTINGS={};
const displayMobile=m=>{let d=String(m||'').replace(/[^0-9]/g,'');if(d.startsWith('0092'))d=d.slice(2);else if(d.startsWith('0'))d='92'+d.slice(1);else if(d.length===10&&d.startsWith('3'))d='92'+d;return /^923\d{9}$/.test(d)?'0'+d.slice(2):(m||'');};
const officialWhatsAppLine=()=>SETTINGS.whatsappSenderNumber?('Official WhatsApp: '+displayMobile(SETTINGS.whatsappSenderNumber)+(SETTINGS.whatsappSenderName?' ('+SETTINGS.whatsappSenderName+')':'')):'';
const CATS=['MDCAT / NUMS','ECAT — Chemistry (Pre-Engineering)','ECAT — Computer Science (ICS)'];
const allowedSubjects=()=>ME&&ME.role==='teacher'?[...new Set((ME.assignments||[]).map(a=>a.subject))]:SUBJS;
const allowedCats=()=>ME&&ME.role==='teacher'?[...new Set((ME.assignments||[]).map(a=>a.category))]:CATS;
const SUBJS=['Biology','Chemistry','Physics','Mathematics','Computer Science','English','Logical Reasoning'];
const PAST=[['ECAT 2015','ECAT-2015-UET.pdf'],['ECAT 2016','ECAT-2016-UET.pdf'],['ECAT 2017','ECAT-2017-UET.pdf'],['ECAT 2019','ECAT-2019-UET.pdf'],['MDCAT 2016','MDCAT-2016-UHS.pdf'],['MDCAT 2018','MDCAT-2018-UHS.pdf'],['MDCAT 2019 (no key in file)','MDCAT-2019-UHS.pdf'],['MDCAT 2023','MDCAT-2023-UHS.pdf'],['MDCAT 2024','MDCAT-2024-UHS.pdf'],['MDCAT 2025','MDCAT-2025-UHS.pdf'],['NUMS 2025','NUMS-2025.pdf']];
async function api(path,opts={}){
  const r=await fetch('/api'+path,{headers:{'Content-Type':'application/json'},...opts,body:opts.body?JSON.stringify(opts.body):undefined});
  const d=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(d.error||('Error '+r.status));
  return d;
}
const post=(p,b)=>api(p,{method:'POST',body:b||{}});
function msg(el,text,ok){el.innerHTML=`<p class="${ok?'ok':'err'}">${esc(text)}</p>`;}
/* All test times are shown and entered in Pakistan Time (UTC+5). */
const pktInput=iso=>{if(!iso)return'';const d=new Date(iso);if(isNaN(d))return String(iso).slice(0,16);return new Date(d.getTime()+5*3600e3).toISOString().slice(0,16);};
const pktShow=iso=>pktInput(iso)?pktInput(iso).replace('T',' ')+' PKT':'—';
const fromPktInput=v=>v?new Date(v+':00+05:00').toISOString():null;
const testState=x=>{const n=Date.now();if(x.status==='closed')return'Closed';if(x.opensAt&&new Date(x.opensAt)>n)return'Upcoming';if(x.closesAt&&new Date(x.closesAt)<n)return'Ended';return'Open';};
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});

async function boot(){
  try{ ME=(await api('/me')).user; }catch{ ME=null; }
  SETTINGS={}; if(ME&&ME.role==='principal'){try{SETTINGS=(await api('/settings')).settings||{};}catch{}}
  $('#who').innerHTML=ME?`${esc(ME.name)} (${esc(ME.role.charAt(0).toUpperCase()+ME.role.slice(1))}) <button class="btn alt" id="notifBtn" onclick="enableNotifications()">🔔 Enable Notifications</button> <button class="btn alt" onclick="logout()">Logout</button>`:''; if(ME)startNotificationPolling();
  if(!ME) return loginView();
  if(ME.mustChange) return changePwView(true);
  shell();
}
window.logout=async()=>{await post('/logout');ME=null;boot();};
function loginView(){
  app.innerHTML=`<div class="card" style="max-width:440px;margin:30px auto">
  <h2>Login</h2><p class="muted">Student username = roll number (4 numbers). Teacher / Accounts / Principal use their username.</p>
  <label>Username</label><input id="u" autocomplete="username">
  <label>Password</label><input id="p" type="password" autocomplete="current-password">
  <button class="btn" onclick="doLogin()">Login</button><div id="m"></div>
  <details><summary>First time? Create Principal (one time)</summary>
  <label>Setup secret (from Vercel env)</label><input id="ss" type="password">
  <label>Principal username</label><input id="su"><label>Password</label><input id="sp" type="password">
  <button class="btn alt" onclick="doSetup()">Create Principal</button></details></div>`;
}
window.doLogin=async()=>{try{ME=(await post('/login',{username:$('#u').value,password:$('#p').value})).user;boot();}catch(e){msg($('#m'),e.message);}};
window.doSetup=async()=>{try{ME=(await post('/setup',{secret:$('#ss').value,username:$('#su').value,password:$('#sp').value,name:'Principal'})).user;boot();}catch(e){msg($('#m'),e.message);}};
function changePwView(first){
  app.innerHTML=`<div class="card" style="max-width:440px;margin:30px auto"><h2>${first?'Set your own password':'Change password'}</h2>
  <label>Current / temporary password</label><input id="cp" type="password">
  <label>New password (min 6)</label><input id="np" type="password">
  <button class="btn" onclick="doChangePw()">Save</button><div id="m"></div></div>`;
}
window.doChangePw=async()=>{try{await post('/change-password',{current:$('#cp').value,next:$('#np').value});ME.mustChange=false;boot();}catch(e){msg($('#m'),e.message);}};

const TABS={
 principal:[['home','🏠','Overview'],['students','🎓','Students'],['mcqs','📝','MCQs / Tests'],['results','📊','Results'],['attendance','✅','Attendance'],['fees','💰','Fees'],['staff','👥','Staff & Salary'],['messages','💬','Message Zone'],['past','📄','Past Papers / Downloads'],['notices','📢','Notices']],
 teacher:[['home','🏠','Overview'],['mcqs','📝','MCQs / Tests'],['results','📊','Paper Results'],['past','📄','Past Papers / Downloads'],['notices','📢','Notices']],
 accounts:[['home','🏠','Overview'],['students','🎓','Students'],['attendance','✅','Attendance'],['fees','💰','Fees'],['staff','👥','Staff'],['past','📄','Past Papers / Downloads'],['notices','📢','Notices']],
 student:[['home','🏠','Home'],['scheduled','⏱️','Scheduled Test'],['practice','📚','Practice Test'],['results','📊','Results'],['attendance','✅','Attendance'],['fees','💰','Fee'],['past','📄','Past Papers / Downloads'],['notices','📢','Notices']]
};
function shell(){
  const tabs=TABS[ME.role]||TABS.student;
  if(!tabs.some(t=>t[0]===TAB))TAB='home';
  app.innerHTML=`<div class="layout"><nav class="tabs">${tabs.map(t=>`<button class="${TAB===t[0]?'on':''}" onclick="go('${t[0]}')">${t[1]} <span>${t[2]}</span></button>`).join('')}</nav><section id="view"></section></div>`;
  return VIEWS[TAB]($('#view'));
}
window.go=t=>{TAB=t;shell();};
/* Dashboard cards open their own field (v19). opts: {studentFilter, feeFilter, anchor} */
window.goCard=async(tab,opts={})=>{
  const tabs=TABS[ME.role]||TABS.student;
  if(opts.studentFilter)window._studentFilter=opts.studentFilter;
  if(opts.feeFilter!==undefined)window._feeFilter=opts.feeFilter;
  if(tab==='home'||!tabs.some(t=>t[0]===tab)){
    if(opts.anchor){const el=document.getElementById(opts.anchor);if(el){el.scrollIntoView({behavior:'smooth',block:'start'});el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),1600);}}
    return;
  }
  TAB=tab;
  try{await shell();}catch(e){}
  const el=opts.anchor&&document.getElementById(opts.anchor);
  if(el){el.scrollIntoView({behavior:'smooth',block:'start'});el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),1600);}
  else window.scrollTo({top:0,behavior:'smooth'});
};
const VIEWS={};
VIEWS.home=async v=>{
  const d=await api('/dashboard'); const n=await api('/notices');
  let h=`<div class="card"><h2>${esc(ME.name||ME.username)}</h2>
  ${ME.photo?`<img src="${ME.photo}" style="width:120px;height:120px;object-fit:cover;border-radius:50%">`:'<p class="muted">No profile picture</p>'}
  <h3>Profile Picture</h3><input id="profilePhoto" type="file" accept="image/*">
  <button class="btn" onclick="uploadProfilePhoto()">Upload Picture</button>
  ${ME.photo?'<button class="btn alt" onclick="removeProfilePhoto()">Remove</button>':''}<div id="pm"></div></div>`;
  if(ME.role==='student'){
    if(d.feeLock&&d.feeLock.locked)h+=`<div class="alert">⚠️ ${esc(d.feeLock.reason)}</div>`;
    if(d.feeDue&&d.feeDue.length)h+=`<div class="alert">Fee due: ${d.feeDue.map(c=>esc(c.month)+' Rs '+c.balance).join(', ')}</div>`;
    h+=`<div class="card"><h2>${esc(d.me.name)}</h2><p>Roll ${esc(d.me.rollNumber)} · ${esc(d.me.class)} · ${esc(d.me.category)}</p>
    <h3>Parent email</h3><p class="muted">Write parent email twice. It goes to Principal only.</p>
    <div class="row"><input id="pe1" placeholder="Parent email"><input id="pe2" placeholder="Write again"></div>
    <button class="btn" onclick="saveParentEmail()">Save parent email</button><div id="m"></div></div>`;
  }else{
    const cards=[
      ['Active Students',d.activeStudents,"goCard('students',{studentFilter:'active',anchor:'studentsCard'})",'Open Active Students'],
      ['Students Signed In', d.signedInStudents + ' / ' + d.activeStudents,"goCard('home',{anchor:'signedInCard'})",'View Signed In Students'],
      ['Fee Received Today','Rs '+d.feeReceivedToday,"goCard('fees',{feeFilter:'today',anchor:'feesCard'})",'Open Fees received today'],
      ['Fee This Month','Rs '+d.feeThisMonth,"goCard('fees',{feeFilter:'month',anchor:'feesCard'})",'Open Fees received this month'],
      ['Generated Fee Total','Rs '+d.feeGenerated,"goCard('fees',{feeFilter:'all',anchor:'feesCard'})",'Open all Fee challans'],
      ['Pending Fee','Rs '+d.feePending,"goCard('fees',{feeFilter:'pending',anchor:'feesCard'})",'Open Pending Fees'],
      ['Attendance Today',d.attendanceToday,"goCard('attendance',{anchor:'attendanceCard'})",'Open Attendance'],
      ['Teachers / Staff',d.staff,"goCard('staff',{anchor:'staffCard'})",'Open Teachers / Staff'],
      ['Tests',d.tests,"goCard('mcqs',{anchor:'testsCard'})",'Open Scheduled Tests'],
      ['Practice MCQs',d.practiceMcqs,"goCard('mcqs',{anchor:'practiceBankCard'})",'Open Practice Bank'],
      ['Attempts',d.attempts,"goCard('results',{anchor:'resultsCard'})",'View attempted students and Results'],
      ['Withdrawals',d.withdrawn,"goCard('students',{studentFilter:'withdrawn',anchor:'studentsCard'})",'Open Withdrawn Students']];
    const roleCards=ME.role==='teacher'?['Tests','Practice MCQs','Attempts']:ME.role==='accounts'?['Active Students','Fee Received Today','Fee This Month','Generated Fee Total','Pending Fee','Attendance Today','Teachers / Staff','Withdrawals']:null;
    const visibleCards=roleCards?cards.filter(c=>roleCards.includes(c[0])):cards;
    const myTabs=(TABS[ME.role]||[]).map(t=>t[0]);
    const cardTab={'Active Students':'students','Fee Received Today':'fees','Fee This Month':'fees','Generated Fee Total':'fees','Pending Fee':'fees','Attendance Today':'attendance','Teachers / Staff':'staff','Tests':'mcqs','Practice MCQs':'mcqs','Attempts':'results','Withdrawals':'students'};
    h+=`<div class="card"><h2>${esc(ME.role.charAt(0).toUpperCase()+ME.role.slice(1))} Dashboard</h2>${ME.role==='teacher'?'<p class="muted">Teacher access is limited to papers: MCQs / Tests and Paper Results for your assigned subject and category. Student records, parent contacts, fees, attendance and SMS / WhatsApp sending are not available at the teacher end.</p>':ME.role==='accounts'?'<p class="muted">Accounts access is limited to fees, attendance and basic student lists for challans. Parent contacts, results, Message Zone and SMS / WhatsApp sending are Principal only.</p>':'<p class="muted">Tap any card to open its field.</p>'}<div class="grid">${visibleCards.map(c=>{
      const tab=cardTab[c[0]]; const openable=!tab||myTabs.includes(tab);
      return openable?`<button type="button" class="stat stat-link" title="${c[3]}" aria-label="${c[3]}" onclick="${c[2]}"><span>${c[0]}</span><b>${c[1]}</b><small>Tap to open ›</small></button>`:`<div class="stat"><span>${c[0]}</span><b>${c[1]}</b></div>`;
    }).join('')}</div></div>`;
  if(ME.role==='principal'&&d.signedInList)h+='<div class="card" id="signedInCard"><h3>Signed In Students</h3>'+(d.signedInList.length?'<ul>'+d.signedInList.map(s=>'<li>'+esc(s.roll)+' - '+esc(s.name)+'</li>').join('')+'</ul>':'<p class="muted">None</p>')+'</div>';
    if(ME.role==='principal')h+=`<div class="card"><h3>Setup checklist</h3><ol>
      <li>Students tab → Bulk Import Students (101 students file)</li>
      <li>MCQs tab → Bulk Import Practice Bank files</li>
      <li>Staff tab → create Teacher / Accounts logins</li>
      <li>Fees tab → create challans (manual amount + due date)</li></ol>
      <label>Practice fee-lock grace days after due date</label><input id="grace" type="number" value="${SETTINGS.graceDays??3}" style="max-width:120px">
      <button class="btn alt" onclick="saveGrace()">Save grace days</button><div id="m"></div></div>
    <div class="card" id="whatsappSenderCard"><h3>WhatsApp Sender Number</h3>
      <p><b>Current official WhatsApp number:</b> ${SETTINGS.whatsappSenderNumber?esc(displayMobile(SETTINGS.whatsappSenderNumber))+(SETTINGS.whatsappSenderName?' — '+esc(SETTINGS.whatsappSenderName):''):'Not set'}</p>
      <p class="muted"><b>Important:</b> WhatsApp messages from this LMS open in the WhatsApp app on the sending phone. The message is sent from the number that is logged in to WhatsApp / WhatsApp Business on that phone. Saving a number here records and displays the official institute number in the LMS and in welcome messages; it does not change the actual sender by itself.</p>
      <p class="muted"><b>To change the sender number:</b> 1) Save the official number below. 2) Open WhatsApp or WhatsApp Business on the sending phone and log in / register with the same number, or add it as a second account / linked device. 3) Then tap a WhatsApp button in the LMS and press Send in WhatsApp. The recipient will see the logged-in number. For automatic backend sending without a phone, a WhatsApp Business Platform / API account is required.</p>
      <label>WhatsApp app on this phone</label><select id="waAppChoice" onchange="saveWhatsAppAppChoice(this.value)" style="max-width:420px">
        <option value="ask">Ask every time — Personal or Business / Second WhatsApp</option>
        <option value="personal">Always Personal WhatsApp</option>
        <option value="business">Always WhatsApp Business / Second WhatsApp</option></select>
      <p class="muted">When a WhatsApp button is tapped, the LMS will ask which WhatsApp to open. <b>Personal</b> opens the normal WhatsApp app; <b>Business / Second</b> opens the WhatsApp Business app on Android. If your second number is a second account inside the same WhatsApp app, switch to that account inside WhatsApp first — a web link cannot select an account inside the app. Teachers and Accounts have no SMS / WhatsApp sending option; only the Principal can send, from the number logged in on the Principal phone.</p>
      <div class="row"><input id="waSenderName" placeholder="Sender name e.g. TAHIR Group of Schools" value="${esc(SETTINGS.whatsappSenderName||'')}"><input id="waSenderNumber" type="tel" placeholder="Official WhatsApp number e.g. 03035600224" value="${esc(displayMobile(SETTINGS.whatsappSenderNumber||''))}"></div>
      <button class="btn" onclick="saveWhatsAppSender()">Save WhatsApp Sender</button> <button class="btn alt" onclick="clearWhatsAppSender()">Clear</button><div id="waMsg"></div></div>`;
  }
  h+=`<div class="card" id="noticesCard"><h3>Notices</h3>${n.notices.map(x=>`<p><b>${esc(x.title)}</b> — ${esc(x.text)}</p>`).join('')||'<p class="muted">No notices</p>'}</div>`;
  v.innerHTML=h; const waSel=document.getElementById('waAppChoice'); if(waSel)waSel.value=waAppPref();
};
window.uploadProfilePhoto=async()=>{
  const f=$('#profilePhoto').files[0]; if(!f)return msg($('#pm'),'Choose a picture first');
  const img=new Image(); img.src=URL.createObjectURL(f); await img.decode();
  const c=document.createElement('canvas'); const side=Math.min(img.width,img.height); c.width=c.height=400;
  c.getContext('2d').drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,400,400);
  try{await post('/photo',{photo:c.toDataURL('image/jpeg',0.85)});ME.photo=c.toDataURL('image/jpeg',0.85);shell();}catch(e){msg($('#pm'),e.message);}
};
window.removeProfilePhoto=async()=>{await post('/photo',{photo:null});ME.photo=null;shell();};
window.saveParentEmail=async()=>{try{await post('/parent-email',{email:$('#pe1').value,confirm:$('#pe2').value});msg($('#m'),'Saved. Thank you.',true);}catch(e){msg($('#m'),e.message);}};
window.saveGrace=async()=>{try{SETTINGS=(await post('/settings',{graceDays:$('#grace').value})).settings||SETTINGS;msg($('#m'),'Saved',true);}catch(e){msg($('#m'),e.message);}};
window.saveWhatsAppSender=async()=>{try{SETTINGS=(await post('/settings',{whatsappSenderName:$('#waSenderName').value,whatsappSenderNumber:$('#waSenderNumber').value})).settings||SETTINGS;msg($('#waMsg'),'Saved. Now make sure WhatsApp on the sending phone is logged in with this same number.',true);setTimeout(shell,1200);}catch(e){msg($('#waMsg'),e.message);}};
window.clearWhatsAppSender=async()=>{if(!confirm('Clear the official WhatsApp sender number from LMS settings?'))return;try{SETTINGS=(await post('/settings',{whatsappSenderName:'',whatsappSenderNumber:''})).settings||{};shell();}catch(e){msg($('#waMsg'),e.message);}};
VIEWS.past=v=>{v.innerHTML=`<div class="card"><h2>MDCAT Syllabus — download</h2><p class="muted">For teachers and students. Original PMDC syllabus and TAHIR institute mapping with new books.</p>
<table><tr><td><b>PMDC MDCAT Syllabus 2026 (Original)</b></td><td><a href="/downloads/PMDC-MDCAT-Syllabus-2026.pdf" download>Download PDF</a></td></tr>
<tr><td><b>TAHIR MDCAT Syllabus — New Books Mapping (Institute)</b></td><td><a href="/downloads/TAHIR-MDCAT-Syllabus-New-Books-Mapping.pdf" download>Download PDF</a></td></tr></table></div>
<div class="card"><h2>Past Papers — download</h2><p class="muted">Previous years MDCAT / ECAT / NUMS papers.</p>
<table>${PAST.map(p=>`<tr><td>${p[0]}</td><td><a href="/past-papers/${p[1]}" download>Download PDF</a></td></tr>`).join('')}</table></div>`;};
VIEWS.notices=async v=>{
  const n=await api('/notices');
  let mine=[];
  try{mine=(await api('/notifications')).notifications||[];}catch{}
  const targeted=mine.filter(x=>x.kind==='selected');
  let h='';
  if(ME.role==='principal'){
    const d=await api('/students'); window._students=d.students;
    const today=new Date(); const localDate=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
    h+=`<div class="card" id="sendNotificationCard"><h2>🔔 Send Notification to Selected Students</h2>
    <p class="muted">Select students below, type the notification, then tap <b>Send Notification</b>. It will appear at the top of the selected students' mobiles, like a banking-app notification. Students must tap <b>Enable Notifications → Allow</b> once on their mobile.</p>
    <h3>1. Select students</h3>
    <div class="row">
      <button class="btn alt" onclick="quickSelectStudents('all')">Select All Active</button>
      <button class="btn alt" onclick="quickSelectStudents('category','MDCAT / NUMS')">Select All MDCAT / NUMS</button>
      <button class="btn alt" onclick="quickSelectStudents('category','ECAT — Chemistry (Pre-Engineering)')">Select All ECAT Chemistry</button>
      <button class="btn alt" onclick="quickSelectStudents('category','ECAT — Computer Science (ICS)')">Select All ECAT ICS</button>
      <button class="btn alt" onclick="quickSelectStudents('year','First Year')">Select All First Year</button>
      <button class="btn alt" onclick="quickSelectStudents('year','Second Year')">Select All Second Year</button>
    </div>
    <h3>Select by attendance</h3>
    <div class="row">
      <label>Date<input id="notifAttDate" type="date" value="${localDate}" onchange="loadNotifAttendance()"></label>
      <label>Subject<select id="notifAttSubject" onchange="loadNotifAttendance()"><option>General</option>${SUBJS.map(x=>`<option>${x}</option>`).join('')}</select></label>
    </div>
    <div class="row">
      <button class="btn" onclick="quickSelectAttendance('Present')">Select All Present</button>
      <button class="btn warn" onclick="quickSelectAttendance('Absent')">Select All Absent</button>
      <button class="btn alt" onclick="quickSelectAttendance('Leave')">Select All Leave</button>
      <button class="btn alt" onclick="clearNotifSelection()">Clear Selection</button>
    </div>
    <p class="muted" id="notifAttCount">Loading attendance…</p>
    <input id="notifStudentSearch" type="search" placeholder="Search student by name, roll number, class or category" oninput="renderNotifStudentList()">
    <div class="notif-student-list" id="notifStudentList"></div>
    <p><b id="notifSelectedCount">0 students selected</b> <span class="muted" id="notifEnabledCount"></span></p>
    <h3>2. Type notification</h3>
    <label>Title<input id="notifTitle" value="TAHIR LMS" maxlength="80"></label>
    <label>Message<textarea id="notifBody" rows="4" maxlength="500" placeholder="Type your notification here…"></textarea></label>
    <button class="btn" id="sendNotifBtn" onclick="sendSelectedNotification('notifTitle','notifBody','notifResult','sendNotifBtn')">🔔 Send Notification</button>
    <div id="notifResult"></div>
    <div id="sentNotifHistory"></div></div>`;
  }
  if(targeted.length)h+=`<div class="card"><h2>My Notifications</h2>${targeted.map(x=>`<p><b>${esc(x.title)}</b><br>${esc(x.body)}<br><span class="muted">${esc(String(x.at||'').slice(0,16).replace('T',' '))}</span></p>`).join('')}</div>`;
  h+=`<div class="card"><h2>Notices</h2>${n.notices.map(x=>`<p><b>${esc(x.title)}</b><br>${esc(x.text)}<br><span class="muted">${esc(x.at.slice(0,10))}</span> ${ME.role==='principal'?`<button class="btn alt" onclick="deleteNotice('${x.id}')">Delete notice</button>`:''}</p>`).join('')||'No notices'}
  ${ME.role==='principal'?`<h3>New notice for everyone</h3><input id="nt" placeholder="Title"><textarea id="nx" placeholder="Text"></textarea><button class="btn" onclick="addNotice()">Publish notice</button><div id="m"></div>`:''}</div>`;
  v.innerHTML=h;
  if(ME.role==='principal'){renderNotifStudentList();loadNotifAttendance();loadSentNotifHistory();}
};
window.addNotice=async()=>{try{await post('/notices',{title:$('#nt').value,text:$('#nx').value});shell();}catch(e){msg($('#m'),e.message);}};
window.deleteNotice=async id=>{if(confirm('Delete this notice?')){await post('/notices/delete',{id});shell();}};


/* ---------- targeted push notifications to selected students (v25) ---------- */
window._notifSelected=window._notifSelected||new Set();
window._notifAttendance=[];
const notifStudents=()=> (window._students||[]).filter(s=>!s.withdrawn);
function updateNotifSelectionUI(){
  const ids=[...window._notifSelected];
  const selected=notifStudents().filter(s=>window._notifSelected.has(s.id));
  const enabled=selected.filter(s=>s.notificationsEnabled).length;
  document.querySelectorAll('[data-notif-count]').forEach(e=>e.textContent=ids.length+' student'+(ids.length===1?'':'s')+' selected');
  const c=document.getElementById('notifSelectedCount'); if(c)c.textContent=ids.length+' student'+(ids.length===1?'':'s')+' selected';
  const e=document.getElementById('notifEnabledCount'); if(e)e.textContent=ids.length?('· '+enabled+' have notifications ON · '+(ids.length-enabled)+' have not enabled notifications yet'):'';
  document.querySelectorAll('.notif-check').forEach(cb=>{cb.checked=window._notifSelected.has(cb.value);});
  const all=document.getElementById('notifSelectAllShown');
  if(all){const shown=window._studentShown||[];all.checked=shown.length>0&&shown.every(s=>window._notifSelected.has(s.id));}
}
window.toggleNotifStudent=(id,on)=>{on?window._notifSelected.add(id):window._notifSelected.delete(id);updateNotifSelectionUI();};
window.clearNotifSelection=()=>{window._notifSelected.clear();updateNotifSelectionUI();};
window.selectAllShownStudents=on=>{(window._studentShown||[]).forEach(s=>{if(!s.withdrawn)on?window._notifSelected.add(s.id):window._notifSelected.delete(s.id);});updateNotifSelectionUI();};
window.quickSelectStudents=(kind,value)=>{
  const list=notifStudents().filter(s=>kind==='all'||(kind==='category'&&s.category===value)||(kind==='year'&&studentYear(s)===value));
  window._notifSelected=new Set(list.map(s=>s.id));updateNotifSelectionUI();
  const r=document.getElementById('notifResult');if(r)msg(r,list.length+' students selected. Now type the notification and tap Send Notification.',true);
};
window.loadNotifAttendance=async()=>{
  const date=document.getElementById('notifAttDate')?.value, subject=document.getElementById('notifAttSubject')?.value||'General';
  const el=document.getElementById('notifAttCount'); if(!date)return;
  try{
    const d=await api('/attendance?date='+encodeURIComponent(date));
    window._notifAttendance=(d.attendance||[]).filter(a=>String(a.subject||'General')===subject);
    const counts={Present:0,Absent:0,Leave:0};
    window._notifAttendance.forEach(a=>{if(counts[a.status]!==undefined)counts[a.status]++;});
    if(el)el.textContent='Attendance on '+date+' ('+subject+'): Present '+counts.Present+' · Absent '+counts.Absent+' · Leave '+counts.Leave+(window._notifAttendance.length?'':' — no attendance saved for this date/subject yet.');
  }catch(e){if(el)el.textContent=e.message;}
};
window.quickSelectAttendance=async status=>{
  await loadNotifAttendance();
  const ids=(window._notifAttendance||[]).filter(a=>a.status===status).map(a=>a.studentId);
  const active=new Set(notifStudents().map(s=>s.id));
  window._notifSelected=new Set(ids.filter(id=>active.has(id)));updateNotifSelectionUI();
  const r=document.getElementById('notifResult');
  if(r)msg(r,window._notifSelected.size?('All '+status+' students selected: '+window._notifSelected.size+'. Now type the notification and tap Send Notification.') : ('No '+status+' student found for the selected date and subject. Please save attendance first, or choose another date.'),window._notifSelected.size>0);
};
window.renderNotifStudentList=()=>{
  const el=document.getElementById('notifStudentList'); if(!el)return;
  const q=(document.getElementById('notifStudentSearch')?.value||'').trim().toLowerCase();
  const list=notifStudents().filter(s=>!q||[s.rollNumber,s.name,s.class,s.section,s.category].join(' ').toLowerCase().includes(q));
  el.innerHTML=list.map(s=>`<label class="pick-item"><input class="notif-check" type="checkbox" value="${esc(s.id)}" ${window._notifSelected.has(s.id)?'checked':''} onchange="toggleNotifStudent('${esc(s.id)}',this.checked)"><span><b>${esc(s.rollNumber)} — ${esc(s.name)}</b><br><span class="muted">${esc(s.class)} ${esc(s.section||'')} · ${esc(s.category)} · ${s.notificationsEnabled?'🔔 Notifications ON':'Notifications not enabled yet'}</span></span></label>`).join('')||'<p class="pick-empty">No student found.</p>';
  updateNotifSelectionUI();
};
window.sendSelectedNotification=async(titleId,bodyId,resultId,btnId)=>{
  const result=document.getElementById(resultId), btn=document.getElementById(btnId);
  const title=(document.getElementById(titleId)?.value||'TAHIR LMS').trim()||'TAHIR LMS';
  const body=(document.getElementById(bodyId)?.value||'').trim();
  const studentIds=[...window._notifSelected];
  if(!studentIds.length){if(result)msg(result,'Please select at least one student first.');return false;}
  if(!body){if(result)msg(result,'Please type the notification message.');return false;}
  if(!confirm('Send this notification to '+studentIds.length+' selected student'+(studentIds.length===1?'':'s')+'?\n\n'+title+'\n'+body))return false;
  if(btn){btn.disabled=true;btn.textContent='Sending…';}
  try{
    const r=await post('/notifications/send',{title,body,studentIds});
    const text='Notification sent to '+r.recipients+' selected student'+(r.recipients===1?'':'s')+'. Push delivered to '+r.pushSent+' mobile'+(r.pushSent===1?'':'s')+' at the top of the screen. '+r.notificationsEnabled+' selected student'+(r.notificationsEnabled===1?' has':'s have')+' notifications ON'+(r.notEnabled?'; '+r.notEnabled+' have not enabled notifications yet, so they must tap Enable Notifications → Allow once. The notification is also saved in their LMS Notices.':'.');
    if(result)msg(result,text,true);
    const bodyEl=document.getElementById(bodyId); if(bodyEl)bodyEl.value='';
    window._notifSelected.clear();updateNotifSelectionUI();loadSentNotifHistory();
    return true;
  }catch(e){if(result)msg(result,e.message);return false;}
  finally{if(btn){btn.disabled=false;btn.textContent='🔔 Send Notification';}}
};
window.loadSentNotifHistory=async()=>{
  const el=document.getElementById('sentNotifHistory'); if(!el||ME.role!=='principal')return;
  try{const d=await api('/notifications/sent');const rows=d.notifications||[];
    el.innerHTML=rows.length?'<h3>Recently sent notifications</h3>'+rows.slice(0,10).map(x=>`<p><b>${esc(x.title)}</b> — ${esc(x.body)}<br><span class="muted">${esc(String(x.at||'').slice(0,16).replace('T',' '))} · ${(x.studentIds||[]).length} selected student(s)</span></p>`).join(''):'';
  }catch{}
};
window.openNotificationComposer=(source)=>{
  const selected=notifStudents().filter(s=>window._notifSelected.has(s.id));
  if(!selected.length){alert('Please select at least one student first. Tick students, or use Select All Absent / Select All Shown.');return;}
  document.getElementById('notifComposer')?.remove();
  const box=document.createElement('div');box.id='notifComposer';box.className='notif-modal';
  const names=selected.slice(0,12).map(s=>esc(s.rollNumber)+' '+esc(s.name)).join(', ')+(selected.length>12?' and '+(selected.length-12)+' more':'');
  box.innerHTML=`<div class="notif-modal-card"><h3>🔔 Send Notification</h3>
  <p><b>${selected.length} student${selected.length===1?'':'s'} selected</b>${source?' — '+esc(source):''}</p>
  <p class="muted">${names}</p>
  <p class="muted">${selected.filter(s=>s.notificationsEnabled).length} have notifications ON. The notification will appear at the top of their mobiles.</p>
  <label>Title<input id="modalNotifTitle" value="TAHIR LMS" maxlength="80"></label>
  <label>Message<textarea id="modalNotifBody" rows="4" maxlength="500" placeholder="Type your notification here…"></textarea></label>
  <button class="btn" id="modalSendNotifBtn" onclick="sendModalNotification()">🔔 Send Notification</button>
  <button class="btn alt" onclick="document.getElementById('notifComposer').remove()">Cancel</button>
  <div id="modalNotifResult"></div></div>`;
  document.body.appendChild(box);
  setTimeout(()=>document.getElementById('modalNotifBody')?.focus(),50);
};
window.sendModalNotification=async()=>{
  const ok=await sendSelectedNotification('modalNotifTitle','modalNotifBody','modalNotifResult','modalSendNotifBtn');
  if(ok)setTimeout(()=>document.getElementById('notifComposer')?.remove(),1800);
};

/* ---------- students / staff / fees / attendance / messages ---------- */
async function readJsonFile(input){
  const f=input.files[0]; if(!f)throw new Error('Choose a file first');
  const text=await f.text(); const d=JSON.parse(text);
  return Array.isArray(d)?d:(d.students||d.mcqs||d.questions||[]);
}
const studentWelcomeMessage=o=>['Assalam-o-Alaikum '+(o.name||'')+',','',
'Welcome to TAHIR Entry Test Preparations LMS. Your student login has been created.','',
'LMS Link: '+lmsLink(),
'Your ID (Username): '+(o.username||o.rollNumber||''),
'Your Password: '+(o.password||''),
(o.category?'Category: '+o.category:''),'',
'Instructions:',
'1. Please login and change your password on first login. Keep your ID and password private. Do not share them with anyone.',
'2. Scheduled Paper: you can attempt each scheduled paper only once, within the given time. Read the instructions carefully before starting. It cannot be attempted again.',
'3. Practice: you can practise again and again (up to 3 attempts for one practice set) — subject, chapter, topic and subtopic wise. After each attempt, review the correct answers, hints and explanations.',
'4. Fee: please pay your fee before the due date. If the fee is not paid, Practice will close after the grace days (3 days after the due date). Scheduled Tests, Results and Attendance will remain open. Practice will open again after fee payment.',
'5. Check Notices, Attendance, Results and Past Papers / Downloads regularly on the LMS.','',
'Best wishes for your entry test preparation.','',officialWhatsAppLine(),
'TAHIR Group of Schools, Colleges & Academies'].filter(x=>x!==null&&x!==undefined).join('\n').replace(/\n{3,}/g,'\n\n');
function studentSendPanel(o){
  window._lastStudentMsg=o;
  return `<span class="ok">Welcome message ready for ${esc(o.name||'student')}:</span> <button class="btn" onclick="sendLastStudent('whatsapp')">Open WhatsApp</button> <button class="btn alt" onclick="sendLastStudent('sms')">Open SMS</button>`;
}
window.sendLastStudent=ch=>{const o=window._lastStudentMsg;if(!o)return;const t=studentWelcomeMessage(o);ch==='sms'?openSMS(o.mobile,t):openWhatsApp(o.mobile,t);};
window.copyStudentMsg=async()=>{const t=$('#studentMsg');try{await navigator.clipboard.writeText(t.value);}catch{t.select();document.execCommand('copy');}const c=$('#copyStudentMsg');if(c)c.innerHTML='<p class="ok">Message copied.</p>';};
function showStudentSend(o){const m=$('#studentSend');if(m)m.innerHTML=studentSendPanel(o);}
window.sendStudentWelcome=async(id,ch)=>{
  const s=(window._students||[]).find(x=>x.id===id); if(!s)return;
  const open=pw=>{const o={name:s.name,username:s.username||s.rollNumber,rollNumber:s.rollNumber,password:pw,mobile:s.parentMobile,category:s.category};const t=studentWelcomeMessage(o);ch==='sms'?openSMS(o.mobile,t):openWhatsApp(o.mobile,t);};
  if(s.temporaryPassword){open(s.temporaryPassword);return;}
  const why=s.passwordChanged?'This student has changed the password, so the present password cannot be sent.':'The original password is not stored in the LMS, so it cannot be sent.';
  if(!confirm(why+'\n\nReset password and send a new welcome message to '+s.name+'?\nThe old password will stop working.'))return;
  try{const r=await post('/students/reset-password',{studentId:id});s.temporaryPassword=r.temporaryPassword;s.passwordChanged=false;open(r.temporaryPassword);}
  catch(e){alert(e.message);}
};
function studentRow(s){
  const status=s.withdrawn?'<b class="err">Withdrawn</b>'+(s.withdrawnAt?'<br><span class="muted">'+esc(String(s.withdrawnAt).slice(0,10))+'</span>':'')+(s.withdrawReason?'<br><span class="muted">'+esc(s.withdrawReason)+'</span>':''):'<span class="ok">Active</span>';
  return `<tr>${ME.role==='principal'?`<td>${s.withdrawn?'':`<input class="notif-check" type="checkbox" value="${esc(s.id)}" ${window._notifSelected.has(s.id)?'checked':''} onchange="toggleNotifStudent('${esc(s.id)}',this.checked)" aria-label="Select ${esc(s.name)} for notification">`}</td>`:''}<td>${esc(s.rollNumber)}</td><td>${esc(s.name)}${ME.role==='principal'&&!s.withdrawn?`<br><span class="muted">${s.notificationsEnabled?'🔔 Notifications ON':'Notifications not enabled'}</span>`:''}</td><td>${esc(s.class)} ${esc(s.section||'')}</td><td>${esc(s.category)}</td><td>${status}</td>
  ${ME.role==='principal'?`<td>${esc(s.parentMobile||'—')}</td><td>
    ${s.withdrawn?`<button class="btn" onclick="toggleWithdraw('${s.id}',false)">Reactivate Student</button>`:`<button class="btn" onclick="sendStudentWelcome('${s.id}','whatsapp')">WhatsApp</button> <button class="btn alt" onclick="sendStudentWelcome('${s.id}','sms')">SMS</button>`}
    <button class="btn alt" onclick="editStudent('${s.id}')">Edit</button> <button class="btn alt" onclick="resetStudentPw('${s.id}')">Reset password</button>
    ${s.withdrawn?'':`<button class="btn alt" onclick="toggleWithdraw('${s.id}',true)">Withdraw</button>`}
    <button class="btn alt" onclick="toggleOverride('${s.id}',${!s.practiceOverride})">${s.practiceOverride?'Remove practice override':'Practice override'}</button></td>`:''}</tr>`;}
window._studentFilter='active';
window._studentClassFilters=window._studentClassFilters||{category:'',year:'',cls:'',section:''};
const studentYear=s=>/second/i.test(s.class||'')?'Second Year':/first/i.test(s.class||'')?'First Year':'';
window.setStudentFilter=f=>{window._studentFilter=f;filterStudents();};
window.clearStudentFilters=()=>{window._studentClassFilters={category:'',year:'',cls:'',section:''};
  ['sfCategory','sfYear','sfClass','sfSection'].forEach(id=>{const e=document.getElementById(id);if(e)e.value='';});
  const q=$('#studentSearch'); if(q)q.value=''; filterStudents();};
window.filterStudents=()=>{
  const q=($('#studentSearch')?.value||'').trim().toLowerCase();
  const f=window._studentFilter||'active';
  const cf=window._studentClassFilters||(window._studentClassFilters={category:'',year:'',cls:'',section:''});
  [['sfCategory','category'],['sfYear','year'],['sfClass','cls'],['sfSection','section']].forEach(([id,key])=>{const e=document.getElementById(id);if(e)cf[key]=e.value;});
  const all=window._students||[];
  const list=all.filter(s=>(f==='all'||(f==='withdrawn'?s.withdrawn:!s.withdrawn))
    &&(!cf.category||s.category===cf.category)
    &&(!cf.year||studentYear(s)===cf.year)
    &&(!cf.cls||(s.class||'')===cf.cls)
    &&(!cf.section||(s.section||'')===cf.section)
    &&(!q||[s.rollNumber,s.name,s.fatherName,s.class,s.section,s.category,s.parentMobile,s.withdrawn?'withdrawn':'active'].join(' ').toLowerCase().includes(q)));
  window._studentShown=list;
  const tb=$('#studentRows'); if(tb)tb.innerHTML=list.map(studentRow).join('')||'<tr><td colspan="8">'+(f==='withdrawn'&&!cf.category&&!cf.year&&!cf.cls&&!cf.section&&!q?'No withdrawn student found. Withdrawn students will appear in this list.':'No student found for the selected filters. Tap Clear Filters to see all students.')+'</td></tr>';
  const act=all.filter(s=>!s.withdrawn).length, wd=all.length-act;
  const chosen=[cf.category,cf.year,cf.cls,cf.section?('Section '+cf.section):''].filter(Boolean);
  const c=$('#studentCount'); if(c)c.textContent='Showing '+list.length+' students'+(chosen.length?' — '+chosen.join(' · '):'')+' — Active: '+act+' · Withdrawn: '+wd+' · Total: '+all.length;
  [['sfActive','active'],['sfWithdrawn','withdrawn'],['sfAll','all']].forEach(([id,val])=>{const b=document.getElementById(id);if(b){b.className='btn'+(f===val?'':' alt');}});
  const ba=document.getElementById('sfActive'); if(ba)ba.textContent='Active Students ('+act+')';
  const bw=document.getElementById('sfWithdrawn'); if(bw)bw.textContent='Withdrawn Students ('+wd+')';
  const bl=document.getElementById('sfAll'); if(bl)bl.textContent='All Students ('+all.length+')';
  updateNotifSelectionUI();
};
VIEWS.students=async v=>{
  if(ME.role==='teacher'){v.innerHTML='<div class="card"><h2>Students</h2><p>Student data is not available at the teacher end. Teacher access is limited to papers: MCQs / Tests and Paper Results.</p></div>';return;}
  const d=await api('/students'); window._students=d.students;
  window._studentFilter=window._studentFilter||'active';
  const cf=window._studentClassFilters||(window._studentClassFilters={category:'',year:'',cls:'',section:''});
  const countOf=fn=>d.students.filter(fn).length;
  const distinct=key=>[...new Set(d.students.map(s=>s[key]||'').filter(Boolean))].sort();
  const opts=(allLabel,values,selected,countFn)=>`<option value="">${allLabel} (${d.students.length})</option>`+values.map(val=>`<option value="${esc(val)}"${val===selected?' selected':''}>${esc(val)} (${countFn(val)})</option>`).join('');
  const catValues=[...CATS,...distinct('category').filter(c=>!CATS.includes(c))];
  const sections=distinct('section');
  v.innerHTML=`<div class="card" id="studentsCard"><h2>Students (${d.students.length})</h2>
  <div class="row"><input id="studentSearch" type="search" placeholder="${ME.role==='principal'?'Search student by name, roll number, class, category or mobile':'Search student by name, roll number, class or category'}" oninput="filterStudents()" style="flex:1;min-width:240px"></div>
  <div class="row" style="margin-top:8px;align-items:end">
    <label style="flex:1;min-width:170px">Category<select id="sfCategory" onchange="filterStudents()" style="width:100%">${opts('All Categories',catValues,cf.category,val=>countOf(s=>s.category===val))}</select></label>
    <label style="flex:1;min-width:150px">Year<select id="sfYear" onchange="filterStudents()" style="width:100%">${opts('All Years',['First Year','Second Year'],cf.year,val=>countOf(s=>studentYear(s)===val))}</select></label>
    <label style="flex:1;min-width:190px">Class<select id="sfClass" onchange="filterStudents()" style="width:100%">${opts('All Classes',distinct('class'),cf.cls,val=>countOf(s=>(s.class||'')===val))}</select></label>
    ${sections.length?`<label style="flex:1;min-width:130px">Section<select id="sfSection" onchange="filterStudents()" style="width:100%">${opts('All Sections',sections,cf.section,val=>countOf(s=>(s.section||'')===val))}</select></label>`:''}
    <button class="btn alt" onclick="clearStudentFilters()">Clear Filters</button>
  </div>
  <p class="muted">Select a category, year or class to view only those students. For example, select MDCAT / NUMS to view only MDCAT students, or First Year to view only First Year students.</p>
  <div class="row" style="margin-top:8px">
    <button class="btn" id="sfActive" onclick="setStudentFilter('active')">Active Students</button>
    <button class="btn alt" id="sfWithdrawn" onclick="setStudentFilter('withdrawn')">Withdrawn Students</button>
    <button class="btn alt" id="sfAll" onclick="setStudentFilter('all')">All Students</button>
  </div>
  <p class="muted">Withdrawn students are not deleted. They appear under <b>Withdrawn Students</b> above. Their LMS login remains blocked and their records, results and fee history are retained. To restore a student, open <b>Withdrawn Students</b> and tap <b>Reactivate Student</b> — the same ID and password will work again.</p>
  <p class="muted" id="studentCount"></p>
  ${ME.role==='principal'?`<div class="notif-toolbar"><b>🔔 Notification selection:</b> <span data-notif-count>0 students selected</span>
    <button class="btn alt" onclick="selectAllShownStudents(true)">Select All Shown</button>
    <button class="btn alt" onclick="clearNotifSelection()">Clear Selection</button>
    <button class="btn" onclick="openNotificationComposer('Students list')">Send Notification to Selected</button>
    <span class="muted">Tick individual students, or filter by category/year/class and tap Select All Shown.</span></div>`:''}
  <div id="studentSend"></div>
  ${ME.role==='principal'?`<h3>Add Student (Manual)</h3>
  <p class="muted">Add one student by hand. The ID (username) will be the roll number. Leave the password blank for an automatic password. After adding, the welcome message with LMS link, ID and password will open below for sending by WhatsApp / SMS.</p>
  <div class="row">
    <input id="nsRoll" inputmode="numeric" maxlength="4" placeholder="Roll number (e.g. 1234)" style="max-width:190px">
    <input id="nsName" placeholder="Student name" style="flex:1;min-width:180px">
    <input id="nsFather" placeholder="Father name" style="flex:1;min-width:180px">
  </div>
  <div class="row">
    <select id="nsYear"><option>First Year</option><option>Second Year</option></select>
    <select id="nsGroup"><option>PRE-MEDICAL</option><option>PRE-ENGINEERING</option><option>ICS</option></select>
    <input id="nsSection" placeholder="Section (optional)" style="max-width:170px">
    <select id="nsCat">${CATS.map(c=>`<option>${c}</option>`).join('')}</select>
  </div>
  <div class="row">
    <input id="nsMobile" type="tel" placeholder="Parent mobile (for WhatsApp / SMS)" style="flex:1;min-width:210px">
    <input id="nsEmail" type="email" placeholder="Parent email (optional)" style="flex:1;min-width:210px">
    <input id="nsPw" placeholder="Password (optional, automatic if blank)" style="flex:1;min-width:230px">
  </div>
  <button class="btn" onclick="addStudentManual()">Add Student</button><div id="addStudentMsg"></div>
  <h3>Bulk Import Students</h3><p class="muted">Upload the students JSON file given by Muse. Temporary passwords are shown once — give each student only their own.</p>
  <input type="file" id="impFile" accept=".json"><button class="btn" onclick="importStudents()">Import students</button>
  <button class="btn alt" onclick="exportStudents()">Export backup JSON</button><div id="m"></div>`:''}
  <div style="overflow:auto"><table><tr>${ME.role==='principal'?'<th><input id="notifSelectAllShown" type="checkbox" onchange="selectAllShownStudents(this.checked)" aria-label="Select all shown students"></th>':''}<th>Roll</th><th>Name</th><th>Class</th><th>Category</th><th>Status</th>${ME.role==='principal'?'<th>Parent mobile (Principal only)</th><th>Actions</th>':''}</tr>
  <tbody id="studentRows"></tbody>
  </table></div></div>`;
  filterStudents();
};
window.addStudentManual=async()=>{
  const val=id=>($('#'+id)?.value||'').trim();
  const roll=val('nsRoll'), name=val('nsName');
  const m=$('#addStudentMsg');
  if(!/^\d{1,4}$/.test(roll)){msg(m,'Enter a valid roll number (numbers only, up to 4 digits).');return;}
  if(!name){msg(m,'Enter the student name.');return;}
  try{
    const r=await post('/students/add',{rollNumber:roll,name,fatherName:val('nsFather'),
      class:val('nsYear')+' '+val('nsGroup'),section:val('nsSection'),group:val('nsGroup'),category:val('nsCat'),
      parentMobile:val('nsMobile'),parentEmail:val('nsEmail'),password:val('nsPw')});
    const st=r.student;
    window._students=[...(window._students||[]),st].sort((a,b)=>a.rollNumber.localeCompare(b.rollNumber));
    const h=document.querySelector('.card h2'); if(h)h.textContent='Students ('+window._students.length+')';
    window._studentFilter='active'; filterStudents();
    ['nsRoll','nsName','nsFather','nsSection','nsMobile','nsEmail','nsPw'].forEach(id=>{const e=$('#'+id);if(e)e.value='';});
    msg(m,'Student added: '+st.rollNumber+' — '+st.name+'. Tap WhatsApp or SMS to send the welcome message directly.',true);
    showStudentSend({name:st.name,username:st.username||st.rollNumber,rollNumber:st.rollNumber,password:st.temporaryPassword,mobile:st.parentMobile,category:st.category});
  }catch(e){msg(m,e.message);}
};
window.importStudents=async()=>{try{const rows=await readJsonFile($('#impFile'));const r=await post('/import/students',{students:rows});
  $('#m').innerHTML=`<p class="ok">Added ${r.added}, updated ${r.updated}. ${esc(r.note)}</p>`+
  (window._issued=r.issued, r.issued.length?`<table><tr><th>Roll</th><th>Name</th><th>Temporary password</th><th>Send Welcome</th></tr>${r.issued.map((x,i)=>`<tr><td>${x.rollNumber}</td><td>${esc(x.name)}</td><td><b>${x.temporaryPassword}</b></td><td><button class="btn" onclick="sendIssuedWelcome(${i},'whatsapp')">WhatsApp</button> <button class="btn alt" onclick="sendIssuedWelcome(${i},'sms')">SMS</button></td></tr>`).join('')}</table>`:'');
}catch(e){msg($('#m'),e.message);}};
window.sendIssuedWelcome=(i,ch)=>{const x=(window._issued||[])[i];if(!x)return;const o={name:x.name,username:x.rollNumber,rollNumber:x.rollNumber,password:x.temporaryPassword,mobile:x.parentMobile,category:x.category};const t=studentWelcomeMessage(o);ch==='sms'?openSMS(o.mobile,t):openWhatsApp(o.mobile,t);};
window.exportStudents=async()=>{const d=await api('/export/students');download('tahir-students-backup.json',JSON.stringify(d,null,2),'application/json');};
window.resetStudentPw=async id=>{const s=(window._students||[]).find(x=>x.id===id)||{};if(!confirm('Reset password for '+(s.name||'this student')+'? The old password will stop working.'))return;const r=await post('/students/reset-password',{studentId:id});s.temporaryPassword=r.temporaryPassword;s.passwordChanged=false;showStudentSend({name:s.name,username:r.username,rollNumber:s.rollNumber,password:r.temporaryPassword,mobile:s.parentMobile,category:s.category});};
window.toggleWithdraw=async(id,w)=>{
  const s=(window._students||[]).find(x=>x.id===id)||{};
  let reason='';
  if(w){ if(!confirm('Withdraw '+(s.name||'this student')+' ('+(s.rollNumber||'')+')?\n\nThe student will move to the Withdrawn Students list, LMS login will be blocked, and records will be retained. The student can be reactivated later.'))return;
    reason=prompt('Reason for withdrawal (optional)','')||''; }
  else if(!confirm('Reactivate '+(s.name||'this student')+' ('+(s.rollNumber||'')+')?\n\nThe student will return to Active Students and the same ID and password will work again.'))return;
  try{await post('/students/update',{id,withdrawn:w,reason});window._studentFilter=w?'withdrawn':'active';shell();}
  catch(e){alert(e.message);}
}; window.editStudent=async id=>{const s=(window._students||[]).find(x=>x.id===id)||{}; const name=prompt('Name',s.name||''); if(name===null)return; const fatherName=prompt('Father name',s.fatherName||''); if(fatherName===null)return; const cls=prompt('Class',s.class||''); if(cls===null)return; const section=prompt('Section',s.section||''); if(section===null)return; const group=prompt('Group',s.group||''); if(group===null)return; const category=prompt('Category',s.category||''); if(category===null)return; const parentMobile=prompt('Parent mobile',s.parentMobile||''); if(parentMobile===null)return; await post('/students/update',{id,name,fatherName,class:cls,section,group,category,parentMobile}); shell();};
window.toggleOverride=async(id,o)=>{await post('/students/update',{id,practiceOverride:o});shell();};
function download(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();}


/* ---------- staff login Send SMS / WhatsApp ---------- */
const lmsLink=()=>/localhost|127\.0\.0\.1/.test(location.hostname)?'https://tahir-lms.onrender.com':location.origin;
const canSendMessages=()=>ME&&ME.role==='principal';
const waAppPref=()=>{try{const v=localStorage.getItem('tahir-lms-whatsapp-app');return ['ask','personal','business'].includes(v)?v:'ask';}catch{return 'ask';}};
window.saveWhatsAppAppChoice=v=>{try{localStorage.setItem('tahir-lms-whatsapp-app',['personal','business'].includes(v)?v:'ask');}catch{}};
const launchWhatsApp=(app,mobile,text)=>{
  const num=normMobile(mobile);
  const fallback=num?`https://wa.me/${num}?text=${encodeURIComponent(text)}`:`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
  if(/Android/i.test(navigator.userAgent)){
    const pkg=app==='business'?'com.whatsapp.w4b':'com.whatsapp';
    const q=(num?'phone='+num+'&':'')+'text='+encodeURIComponent(text);
    location.href='intent://send?'+q+'#Intent;scheme=whatsapp;package='+pkg+';S.browser_fallback_url='+encodeURIComponent(fallback)+';end';
  }else location.href=fallback;
};
const openWhatsApp=(mobile,text)=>{
  if(!canSendMessages()){alert('WhatsApp and SMS sending is available to the Principal only.');return;}
  const pref=waAppPref();
  if(pref!=='ask'){launchWhatsApp(pref,mobile,text);return;}
  document.getElementById('waChooser')?.remove();
  const box=document.createElement('div');box.id='waChooser';
  box.setAttribute('style','position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px');
  box.innerHTML=`<div style="background:#fff;color:#123;max-width:420px;width:100%;border-radius:14px;padding:20px;box-shadow:0 10px 40px rgba(0,0,0,.35)">
    <h3 style="margin:0 0 8px">Which WhatsApp?</h3>
    <p class="muted">Choose the WhatsApp app on this phone. The message will be sent from the number logged in to that app.</p>
    <div style="display:grid;gap:10px;margin-top:14px">
      <button class="btn" id="waPersonal">Personal WhatsApp</button>
      <button class="btn" id="waBusiness">WhatsApp Business / Second WhatsApp</button>
      <button class="btn alt" id="waCancel">Cancel</button>
    </div>
    <label style="display:block;margin-top:14px"><input type="checkbox" id="waRemember"> Remember my choice on this phone</label>
    <p class="muted">If the second number is a second account inside the same WhatsApp app, switch account inside WhatsApp first.</p></div>`;
  document.body.appendChild(box);
  const choose=app=>{if(box.querySelector('#waRemember').checked)window.saveWhatsAppAppChoice(app);box.remove();launchWhatsApp(app,mobile,text);};
  box.querySelector('#waPersonal').onclick=()=>choose('personal');
  box.querySelector('#waBusiness').onclick=()=>choose('business');
  box.querySelector('#waCancel').onclick=()=>box.remove();
  box.onclick=e=>{if(e.target===box)box.remove();};
};
const openSMS=(mobile,text)=>{if(!canSendMessages()){alert('WhatsApp and SMS sending is available to the Principal only.');return;}const num=normMobile(mobile);location.href=(num?`sms:+${num}`:'sms:')+`?&body=${encodeURIComponent(text)}`;};
const directSendButtons=(kind)=>`<button class="btn" onclick="${kind}('whatsapp')">WhatsApp</button> <button class="btn alt" onclick="${kind}('sms')">SMS</button>`;
const normMobile=m=>{let d=String(m||'').replace(/[^0-9]/g,'');if(d.startsWith('0092'))d=d.slice(2);else if(d.startsWith('0'))d='92'+d.slice(1);else if(d.length===10&&d.startsWith('3'))d='92'+d;return d;};
const staffLoginMessage=o=>['Assalam-o-Alaikum '+(o.name||'')+',','',
'Your TAHIR Entry Test Preparations LMS login has been created.','',
'LMS Link: '+lmsLink(),
'Your ID (Username): '+(o.username||''),
'Your Password: '+(o.password||''),
(o.subject?'Subject: '+o.subject:''),
((o.categories&&o.categories.length)?'Category: '+o.categories.join(', '):''),'',
'Please login and change your password on first login. Keep your ID and password private.','',officialWhatsAppLine(),
'TAHIR Group of Schools, Colleges & Academies'].filter(x=>x!==null&&x!==undefined).join('\n').replace(/\n{3,}/g,'\n\n');
function staffSendPanel(o){
  window._lastStaffMsg=o;
  return `<span class="ok">Login message ready for ${esc(o.name||'staff')}:</span> <button class="btn" onclick="sendLastStaff('whatsapp')">Open WhatsApp</button> <button class="btn alt" onclick="sendLastStaff('sms')">Open SMS</button>`;
}
window.sendLastStaff=ch=>{const o=window._lastStaffMsg;if(!o)return;const t=staffLoginMessage(o);ch==='sms'?openSMS(o.mobile,t):openWhatsApp(o.mobile,t);};
window.copyStaffMsg=async()=>{const t=$('#staffMsg');try{await navigator.clipboard.writeText(t.value);}catch{t.select();document.execCommand('copy');}const c=$('#copyMsg');if(c)c.innerHTML='<p class="ok">Message copied.</p>';};
window.sendStaffLogin=async(id,ch)=>{
  const s=(window._staff||[]).find(x=>x.id===id); if(!s)return;
  if(!s.username){alert('No login for this staff member.');return;}
  if(!s.temporaryPassword){alert('Password has been changed by the user. Use Reset password first, then send the new password.');return;}
  let mobile=s.mobile||'';
  if(!normMobile(mobile)){
    mobile=prompt('Enter mobile number of '+s.name+' (for SMS / WhatsApp)','03')||'';
    if(!normMobile(mobile))return;
    try{await post('/staff/update-mobile',{staffId:s.id,mobile});s.mobile=mobile;}catch(e){alert(e.message);return;}
  }
  const o={name:s.name,username:s.username,password:s.temporaryPassword,mobile,subject:s.subject,categories:s.categories};const t=staffLoginMessage(o);ch==='sms'?openSMS(mobile,t):openWhatsApp(mobile,t);
};

VIEWS.staff=async v=>{
  window._staff=[];
  const d=await api('/staff'); window._staff=d.staff||[]; let slips=[];
  if(ME.role==='principal'){try{slips=(await api('/salary')).slips;}catch{}}
  v.innerHTML=`<div class="card" id="staffCard"><h2>Staff</h2>
  ${ME.role==='principal'?`<h3>Add staff / teacher login</h3><div class="row">
    <input id="stName" placeholder="Name"><select id="stDes"><option>Teacher</option><option>Accounts & Attendance Officer</option><option>Principal</option><option>Guard</option><option>Aya</option><option>Office Staff</option><option>Peon</option><option>Driver</option><option>Other</option></select>
    <input id="stUser" placeholder="Username (for login)"><input id="stMobile" type="tel" placeholder="Mobile number (for SMS / WhatsApp)"></div>
    <div class="row"><select id="stSubj"><option value="">Subject</option>${SUBJS.map(s=>`<option>${s}</option>`).join('')}</select>
    <select id="stCat" multiple size="3">${CATS.map(c=>`<option>${c}</option>`).join('')}</select>
    <input id="stSal" type="number" placeholder="Monthly salary package"></div>
    <p class="muted">Teacher: select subject + categories (Ctrl/tap for two or more, e.g. Chemistry MDCAT/NUMS + ECAT Chemistry). Enter the mobile number so the LMS link, ID and password can be sent by SMS / WhatsApp immediately after adding.</p>
    <button class="btn" onclick="addStaff()">Add staff</button><div id="m"></div><div id="staffEdit"></div>`:''}
  ${ME.role==='principal'?`<div class="row"><button class="btn ${(!window._staffFilter||window._staffFilter==='active')?'':'alt'}" onclick="window._staffFilter='active';shell()">Active Staff (${d.staff.filter(s=>!s.withdrawn&&s.active!==false).length})</button><button class="btn ${window._staffFilter==='withdrawn'?'':'alt'}" onclick="window._staffFilter='withdrawn';shell()">Withdrawn Staff (${d.staff.filter(s=>s.withdrawn||s.active===false).length})</button><button class="btn ${window._staffFilter==='all'?'':'alt'}" onclick="window._staffFilter='all';shell()">All Staff (${d.staff.length})</button></div><p class="muted">Withdrawn staff are not deleted. Their login is blocked and records are retained. To restore a staff member, open Withdrawn Staff and tap Reactivate Staff — the same ID and password will work again.</p>`:''}
  <table><tr><th>Name</th><th>Designation</th><th>Subject</th><th>Status</th>${ME.role==='principal'?'<th>Mobile</th><th>Username</th><th>Temporary Password</th><th>Send Login</th><th>Login</th><th>Salary</th><th>Slip</th><th>Edit</th><th>Withdraw / Delete</th>':''}</tr>
  ${d.staff.filter(s=>ME.role!=='principal'||!window._staffFilter||window._staffFilter==='all'||(window._staffFilter==='withdrawn'?(s.withdrawn||s.active===false):!(s.withdrawn||s.active===false))).map(s=>`<tr><td>${esc(s.name)}</td><td>${esc(s.designation)}</td><td>${esc(s.subject||'')}</td><td>${(s.withdrawn||s.active===false)?'<b class="err">Withdrawn</b>'+(s.withdrawnAt?'<br><span class="muted">'+esc(String(s.withdrawnAt).slice(0,10))+'</span>':'')+(s.withdrawReason?'<br><span class="muted">'+esc(s.withdrawReason)+'</span>':''):'<span class="ok">Active</span>'}</td>
  ${ME.role==='principal'?`<td>${esc(s.mobile||'—')}</td><td>${esc(s.username||'No login')}</td><td>${s.temporaryPassword?esc(s.temporaryPassword):(s.passwordChanged?'Changed by user':'Reset to get new')}</td><td>${s.username&&s.temporaryPassword?`<button class="btn" onclick="sendStaffLogin('${s.id}','whatsapp')">WhatsApp</button> <button class="btn alt" onclick="sendStaffLogin('${s.id}','sms')">SMS</button>`:(s.username?'<span class="muted">Reset to send new</span>':'')}</td><td>${s.username?`<button class="btn alt" onclick="resetStaffPw('${esc(s.username)}')">Reset password</button>`:''}</td><td>Rs ${s.salaryPackage||0}</td><td><button class="btn alt" onclick="makeSlip('${s.id}')">Generate slip</button></td><td><button class="btn alt" onclick="editStaff('${s.id}')">Edit</button></td><td>${(s.withdrawn||s.active===false)?`<button class="btn" onclick="toggleStaffWithdraw('${s.id}',false)">Reactivate Staff</button>`:`<button class="btn alt" onclick="toggleStaffWithdraw('${s.id}',true)">Withdraw</button>`} <button class="btn danger" onclick="deleteStaff('${s.id}')">Delete</button></td>`:''}</tr>`).join('')}</table></div>
  ${ME.role==='principal'?`<div class="card"><h3>Salary slips</h3><table><tr><th>Name</th><th>Month</th><th>Net</th><th>Paid</th><th>Balance</th><th></th></tr>
  ${slips.map(s=>`<tr><td>${esc(s.name)}</td><td>${s.month}</td><td>${s.net}</td><td>${s.paid}</td><td>${s.balance}</td><td>${s.balance?`<button class="btn alt" onclick="paySlip('${s.id}',${s.balance})">Pay</button>`:esc(s.receipt||'Paid')}</td></tr>`).join('')}</table></div>`:''}`;
};
window.addStaff=async()=>{try{
  const cats=[...$('#stCat').selectedOptions].map(o=>o.value), subj=$('#stSubj').value;
  const name=$('#stName').value.trim(), username=$('#stUser').value.trim(), mobile=$('#stMobile').value.trim();
  if(username&&!normMobile(mobile)&&!confirm('Mobile number not entered. The LMS link, ID and password cannot be sent by SMS / WhatsApp. Add without mobile number?'))return;
  const r=await post('/staff',{name,designation:$('#stDes').value,username,mobile,subject:subj,
    assignments:subj?cats.map(c=>({subject:subj,category:c})):[],categories:cats,salaryPackage:$('#stSal').value});
  $('#m').innerHTML=`<p class="ok">Added.${r.login?` Login <b>${esc(r.login.username)}</b> temporary password <b>${esc(r.login.temporaryPassword)}</b> (shown once)`:''}</p>`
    +(r.login?staffSendPanel({name,username:r.login.username,password:r.login.temporaryPassword,mobile,subject:subj,categories:cats}):'');
}catch(e){msg($('#m'),e.message);}};
window.resetStaffPw=async username=>{try{
  const r=await post('/staff/reset-password',{username});
  const s=(window._staff||[]).find(x=>String(x.username||'').toLowerCase()===String(username).toLowerCase())||{};
  const m=$('#m');
  if(m){m.innerHTML=`<p class="ok">New temporary password created for <b>${esc(r.username)}</b>.</p>`
    +staffSendPanel({name:r.name||s.name||username,username:r.username,password:r.temporaryPassword,mobile:r.mobile||s.mobile||'',subject:r.subject||s.subject||'',categories:r.categories||s.categories||[]});
    }
  else alert('Username: '+r.username+'\nNew temporary password: '+r.temporaryPassword);
}catch(e){alert(e.message);}};

window.editStaff=id=>{
  const s=(window._staff||[]).find(x=>x.id===id); if(!s)return;
  const des=['Teacher','Accounts & Attendance Officer','Principal','Guard','Aya','Office Staff','Peon','Driver','Other'];
  const cats=s.categories||[];
  $('#staffEdit').innerHTML=`<div class="card" style="border:2px solid #0b6b4f"><h3>Edit staff — ${esc(s.name)}</h3><div class="row">
    <input id="esName" placeholder="Name" value="${esc(s.name||'')}"><select id="esDes">${des.map(d=>`<option ${d===s.designation?'selected':''}>${d}</option>`).join('')}</select>
    <input id="esUser" placeholder="Username (for login)" value="${esc(s.username||'')}"><input id="esMobile" type="tel" placeholder="Mobile number (for SMS / WhatsApp)" value="${esc(s.mobile||'')}"></div>
    <div class="row"><select id="esSubj"><option value="">Subject</option>${SUBJS.map(x=>`<option ${x===s.subject?'selected':''}>${x}</option>`).join('')}</select>
    <select id="esCat" multiple size="3">${CATS.map(c=>`<option ${cats.includes(c)?'selected':''}>${c}</option>`).join('')}</select>
    <input id="esSal" type="number" placeholder="Monthly salary package" value="${s.salaryPackage||''}"></div>
    <p class="muted">Change name, designation, subject, categories, mobile, username or salary, then Save. Teacher subject/categories update the login access also.</p>
    <button class="btn" onclick="saveStaff('${s.id}')">Save changes</button> <button class="btn alt" onclick="document.querySelector('#staffEdit').innerHTML=''">Cancel</button><div id="esMsg"></div></div>`;
  $('#staffEdit').scrollIntoView({behavior:'smooth',block:'center'});
};
window.saveStaff=async id=>{try{
  const cats=[...$('#esCat').selectedOptions].map(o=>o.value);
  const r=await post('/staff/update',{staffId:id,name:$('#esName').value.trim(),designation:$('#esDes').value,username:$('#esUser').value.trim(),mobile:$('#esMobile').value.trim(),subject:$('#esSubj').value,categories:cats,salaryPackage:$('#esSal').value});
  alert('Saved.'+(r.login&&r.login.created?'\nNew login created.\nUsername: '+r.login.username+'\nTemporary password: '+r.login.temporaryPassword:''));
  shell();
}catch(e){msg($('#esMsg'),e.message);}};
window.deleteStaff=async id=>{
  const s=(window._staff||[]).find(x=>x.id===id); if(!s)return;
  if(!confirm('Delete '+s.name+'?\n\nStaff record'+(s.username?' and login ('+s.username+')':'')+' will be deleted. This cannot be undone.'))return;
  try{await post('/staff/delete',{staffId:id});alert(s.name+' deleted.');shell();}catch(e){alert(e.message);}
};

window.toggleStaffWithdraw=async(id,w)=>{
  const s=(window._staff||[]).find(x=>x.id===id); if(!s)return;
  let reason='';
  if(w){ if(!confirm('Withdraw '+s.name+'? Login will be blocked. Records will be retained and you can reactivate later.'))return; reason=prompt('Reason for withdrawal (optional)','')||''; }
  else if(!confirm('Reactivate '+s.name+'? The same ID and password will work again.'))return;
  try{await post(w?'/staff/withdraw':'/staff/reactivate',{staffId:id,reason});window._staffFilter=w?'withdrawn':'active';shell();}catch(e){alert(e.message);}
};
window.makeSlip=async id=>{try{await post('/salary',{staffId:id,month:new Date().toISOString().slice(0,7)});shell();}catch(e){alert(e.message);}};
window.paySlip=async(id,bal)=>{const amt=prompt('Pay amount (balance Rs '+bal+')',bal);if(amt){await post('/salary/pay',{slipId:id,amount:Number(amt)});shell();}};

VIEWS.fees=async v=>{
  const d=await api('/fees');
  const ff=window._feeFilter||'all';
  const today=new Date().toISOString().slice(0,10), month=today.slice(0,7);
  const feeRows=ME.role==='student'?d.challans:d.challans.filter(c=>
    ff==='pending'?c.balance>0:
    ff==='today'?(c.paidAt||'').startsWith(today)&&c.paid>0:
    ff==='month'?c.month===month&&c.paid>0:true);
  const feeNote={pending:'Showing pending fees only (balance remaining).',today:'Showing fees received today only.',month:'Showing fees received this month only.',all:''}[ff]||'';
  v.innerHTML=`<div class="card" id="feesCard"><h2>${ME.role==='student'?'My Fee':'Fees'}</h2>
  ${ME.role!=='student'&&feeNote?`<p class="muted"><b>${feeNote}</b> ${feeRows.length} challan(s). <button class="btn alt" onclick="window._feeFilter='all';shell()">Show all fees</button></p>`:''}
  ${ME.role!=='student'?`<h3>Create challans (whole category)</h3><div class="row">
    <select id="fCat">${CATS.map(c=>`<option>${c}</option>`).join('')}</select>
    <input id="fMonth" placeholder="Month e.g. 2027-01" value="${new Date().toISOString().slice(0,7)}">
    <input id="fAmt" type="number" placeholder="Amount (manual)"><input id="fDue" type="date"></div>
    <button class="btn" onclick="makeChallans()">Create challans</button>
    <h3>Change due date for existing challans</h3><div class="row">
    <select id="fDueCat"><option value="">All categories</option>${CATS.map(c=>`<option>${c}</option>`).join('')}</select>
    <input id="fDueMonth" placeholder="Month e.g. 2027-01" value="${new Date().toISOString().slice(0,7)}">
    <input id="fNewDue" type="date"></div>
    <button class="btn alt" onclick="updateFeeDueDate()">Update due date</button><div id="m"></div>`:''}
  <table><tr><th>Roll</th><th>Name</th><th>Month</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Due</th><th></th></tr>
  ${feeRows.map(c=>`<tr><td>${esc(c.rollNumber)}</td><td>${esc(c.name)}</td><td>${esc(c.month)}</td><td>${c.amount}</td><td>${c.paid}</td><td><b>${c.balance}</b></td><td>${esc(c.dueDate||'')}</td>
  <td>${ME.role!=='student'&&c.balance?`<button class="btn alt" onclick="receiveFee('${c.id}',${c.balance})">Receive</button>`:esc(c.receipt||'')}</td></tr>`).join('')||'<tr><td colspan="8">No challan in this list.</td></tr>'}</table></div>`;
};
window.makeChallans=async()=>{try{const r=await post('/fees/challan',{category:$('#fCat').value,month:$('#fMonth').value,amount:Number($('#fAmt').value),dueDate:$('#fDue').value});
  msg($('#m'),`Created ${r.created}, skipped ${r.skipped}`,true);setTimeout(shell,800);}catch(e){msg($('#m'),e.message);}};
window.updateFeeDueDate=async()=>{try{const r=await post('/fees/update-due-date',{category:$('#fDueCat').value,month:$('#fDueMonth').value,dueDate:$('#fNewDue').value});msg($('#m'),'Due date updated for '+r.updated+' challan(s).',true);setTimeout(shell,900);}catch(e){msg($('#m'),e.message);}};
window.receiveFee=async(id,bal)=>{const amt=prompt('Receive amount (balance Rs '+bal+')',bal);if(amt){await post('/fees/receive',{challanId:id,amount:Number(amt)});shell();}};

VIEWS.attendance=async v=>{
  if(ME.role==='teacher'){v.innerHTML='<div class="card"><h2>Attendance</h2><p>Student attendance and student records are not available at the teacher end. Teacher access is limited to papers.</p></div>';return;}
  if(ME.role==='student'){
    const d=await api('/attendance');
    v.innerHTML=`<div class="card"><h2>My Attendance</h2><table><tr><th>Date</th><th>Subject</th><th>Status</th></tr>
    ${d.attendance.map(a=>`<tr><td>${a.date}</td><td>${esc(a.subject)}</td><td>${esc(a.status)}</td></tr>`).join('')}</table></div>`;return;
  }
  const s=await api('/students'); window._students=s.students;
  const localDate=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  v.innerHTML=`<div class="card" id="attendanceCard"><h2>Mark Attendance</h2><div class="row">
    <input id="aDate" type="date" value="${localDate}" onchange="loadAttendanceStatuses()">
    <select id="aSubj" onchange="loadAttendanceStatuses()"><option>General</option>${allowedSubjects().map(x=>`<option>${x}</option>`).join('')}</select>
    <select id="aCat"><option value="">All categories</option>${CATS.map(c=>`<option>${c}</option>`).join('')}</select></div>
    <button class="btn alt" onclick="loadAttendanceStatuses()">Show Saved Attendance</button>
    ${ME.role==='principal'?`<div class="notif-toolbar"><b>🔔 Send notification by attendance:</b> <span data-notif-count>0 students selected</span><br>
      <button class="btn" onclick="selectAttendanceStatus('Present')">Select All Present</button>
      <button class="btn warn" onclick="selectAttendanceStatus('Absent')">Select All Absent</button>
      <button class="btn alt" onclick="selectAttendanceStatus('Leave')">Select All Leave</button>
      <button class="btn alt" onclick="selectAttendanceStatus('All')">Select All Shown</button>
      <button class="btn alt" onclick="clearNotifSelection()">Clear Selection</button>
      <button class="btn" onclick="openNotificationComposer('Attendance selection')">Send Notification to Selected</button>
      <span class="muted">First mark/save attendance, then tap Select All Absent (or Present/Leave), type the message and send. It will appear at the top of those students' mobiles.</span></div>`:''}
    <div id="list"></div></div>`;
  const rows=s.students.filter(x=>!x.withdrawn);
  $('#list').innerHTML=`<div style="overflow:auto"><table><tr>${ME.role==='principal'?'<th>Select</th>':''}<th>Roll</th><th>Name</th><th>Class</th><th>Category</th><th>Status</th></tr>
  ${rows.map(x=>`<tr data-cat="${esc(x.category)}" data-student-id="${esc(x.id)}">${ME.role==='principal'?`<td><input class="notif-check" type="checkbox" value="${esc(x.id)}" ${window._notifSelected.has(x.id)?'checked':''} onchange="toggleNotifStudent('${esc(x.id)}',this.checked)" aria-label="Select ${esc(x.name)} for notification"></td>`:''}<td>${x.rollNumber}</td><td>${esc(x.name)}${ME.role==='principal'?`<br><span class="muted">${x.notificationsEnabled?'🔔 Notifications ON':'Notifications not enabled'}</span>`:''}</td><td>${esc(x.class)}</td><td>${esc(x.category)}</td>
  <td><select id="att_${x.id}"><option>Present</option><option>Absent</option><option>Leave</option></select></td></tr>`).join('')}</table></div>
  <button class="btn" onclick="saveAttendance()">Save attendance</button><div id="m"></div>`;
  $('#aCat').onchange=e=>{document.querySelectorAll('#list tr[data-cat]').forEach(tr=>tr.style.display=!e.target.value||tr.dataset.cat===e.target.value?'':'none');};
  updateNotifSelectionUI(); loadAttendanceStatuses();
};
window.saveAttendance=async()=>{
  const rows=[...document.querySelectorAll('[id^="att_"]')].filter(el=>el.closest('tr').style.display!=='none')
    .map(el=>({studentId:el.id.slice(4),status:el.value}));
  try{const r=await post('/attendance',{date:$('#aDate').value,subject:$('#aSubj').value,rows});msg($('#m'),'Saved '+r.saved,true);}catch(e){msg($('#m'),e.message);}
};
window.loadAttendanceStatuses=async()=>{
  const date=document.getElementById('aDate')?.value, subject=document.getElementById('aSubj')?.value||'General';
  if(!date)return;
  try{const d=await api('/attendance?date='+encodeURIComponent(date));
    const map=new Map((d.attendance||[]).filter(a=>String(a.subject||'General')===subject).map(a=>[a.studentId,a.status]));
    document.querySelectorAll('[id^="att_"]').forEach(el=>{const st=map.get(el.id.slice(4));if(st)el.value=st;});
  }catch{}
};
window.selectAttendanceStatus=status=>{
  const rows=[...document.querySelectorAll('#list tr[data-student-id]')].filter(tr=>tr.style.display!=='none');
  const chosen=rows.filter(tr=>status==='All'||document.getElementById('att_'+tr.dataset.studentId)?.value===status);
  window._notifSelected=new Set(chosen.map(tr=>tr.dataset.studentId));updateNotifSelectionUI();
  const m=document.getElementById('m');
  if(m)msg(m,chosen.length?('Selected '+chosen.length+' '+(status==='All'?'shown':status)+' student'+(chosen.length===1?'':'s')+'. Tap Send Notification to Selected, type the message and send.') : ('No '+status+' student is shown. Mark attendance first, then select again.'),chosen.length>0);
};

VIEWS.messages=async v=>{
  if(ME.role!=='principal'){v.innerHTML='<div class="card"><h2>Message Zone</h2><p>Message Zone and SMS / WhatsApp sending are available to the Principal only.</p></div>';return;}
  const d=await api('/messages');
  v.innerHTML=`<div class="card"><h2>Message Zone (Principal only)</h2>
  <p class="muted">Preview, then send yourself on WhatsApp/Gmail. Nothing is auto-sent.</p>
  <p><b>Official WhatsApp sender number:</b> ${SETTINGS.whatsappSenderNumber?esc(displayMobile(SETTINGS.whatsappSenderNumber))+(SETTINGS.whatsappSenderName?' — '+esc(SETTINGS.whatsappSenderName):''):'Not set'} <button class="btn alt" onclick="goCard('home',{anchor:'whatsappSenderCard'})">Change in Settings</button></p>
  <p class="muted">WhatsApp opens on this phone, so the actual sender is the number logged in to WhatsApp / WhatsApp Business on this phone. To send from the official number, log in to WhatsApp with that same number first.</p>
  ${d.messages.map(m=>`<div class="card"><b>${esc(m.name)}</b> Roll ${esc(m.rollNumber)} · ${esc(m.kind)} · ${m.sent?'<span class="ok">Sent</span>':'Pending'}
    <textarea id="msg_${m.id}">${esc(m.text)}</textarea>
    ${m.parentMobile?`<button class="btn" onclick="sendZoneWhatsApp('${m.id}','${esc(m.parentMobile)}')">Send via WhatsApp</button>`:''}
    ${m.parentEmail?`<a class="btn alt" style="display:inline-block;text-decoration:none" href="mailto:${esc(m.parentEmail)}?subject=${encodeURIComponent('TAHIR LMS')}&body=${encodeURIComponent(m.text)}">Send via Gmail</a>`:''}
    <button class="btn alt" onclick="markSent('${m.id}')">Mark as sent</button></div>`).join('')||'<p class="muted">No messages yet. Results and Absent/Leave will appear here.</p>'}</div>`;
};
window.sendZoneWhatsApp=(id,mobile)=>{const t=document.getElementById('msg_'+id);openWhatsApp(mobile,t?t.value:'');};
window.markSent=async id=>{await post('/messages/update',{id,text:$('#msg_'+id).value,sent:true});shell();};

/* ---------- MCQs, scheduled, practice, results ---------- */
VIEWS.mcqs=async v=>{
  const t=await api('/tests'); window._tests=t.tests;
  v.innerHTML=`<div class="card" id="testsCard"><h2>Scheduled Test rounds</h2>
  <p class="muted">Create a new test, or use <b>Edit</b> on an existing test to change its opening and closing time. All times are Pakistan Time (PKT).</p>
  <div class="row"><div><label>Category</label><select id="tCat">${CATS.map(c=>`<option>${c}</option>`).join('')}</select></div>
  <div><label>Round</label><input id="tRound" placeholder="Round e.g. R:1"></div>
  <div><label>Opening time (PKT)</label><input id="tOpen" type="datetime-local"></div>
  <div><label>Closing time (PKT)</label><input id="tClose" type="datetime-local"></div></div>
  <button class="btn" onclick="createTest()">Create Scheduled Test</button><div id="m"></div>
  <label>Search tests</label><input id="tSearch" placeholder="Search by test name, category or round" oninput="filterTests()">
  <table><tr><th>Test</th><th>MCQs</th><th>Attempts</th><th>Status</th><th>Open (PKT)</th><th>Close (PKT)</th><th>Actions</th></tr>
  ${t.tests.map(x=>`<tr data-test-search="${esc((x.name+' '+x.category+' '+x.round).toLowerCase())}"><td>${esc(x.name)}</td><td>${x.mcqCount}</td><td>${x.attemptCount||0}</td><td><b>${testState(x)}</b></td><td>${esc(pktShow(x.opensAt))}</td><td>${esc(pktShow(x.closesAt))}</td>
  <td><button class="btn" onclick="viewPaper('${x.id}')">View Paper MCQs</button> <button class="btn alt" onclick="dbSelect('${x.id}','${esc(x.category)}')">Select from Database</button>
      <button class="btn alt" onclick="manualMcq('${x.id}')">Add Manual MCQ</button>
      <button class="btn alt" onclick="editTest('${x.id}')">Edit / Extend Time</button>
      <button class="btn warn" onclick="deleteTest('${x.id}')">Delete</button></td></tr>`).join('')||'<tr><td colspan="7">No scheduled test yet.</td></tr>'}</table></div>
  ${ME.role==='principal'?`<div class="card" id="practiceBankCard"><h2>Practice Bank — Bulk Import</h2>
  <p class="muted">Upload each subject JSON file (Biology, Chemistry, Physics, Mathematics, Computer Science, Logical Reasoning, English). Large files import in parts automatically.</p>
  <input type="file" id="mcqFile" accept=".json" multiple><button class="btn" onclick="importMcqs()">Import Practice MCQs</button><div id="m2"></div></div>`:''}
  <div id="work"></div>`;
};
window.filterTests=()=>{const q=($('#tSearch').value||'').toLowerCase();document.querySelectorAll('[data-test-search]').forEach(tr=>tr.style.display=tr.dataset.testSearch.includes(q)?'':'none');};
window.editTest=id=>{
  const x=(window._tests||[]).find(t=>t.id===id); if(!x)return;
  const principal=ME.role==='principal';
  $('#work').innerHTML=`<div class="card"><h3>Edit Test — ${esc(x.name)}</h3>
  <p class="muted">${x.mcqCount} MCQs · ${x.attemptCount||0} student attempt(s). Changing the closing time here extends the test for students who have not attempted it yet.</p>
  <div class="row"><div><label>Test name</label><input id="eName" value="${esc(x.name)}" ${principal?'':'disabled'}></div>
  <div><label>Category</label><select id="eCat" ${principal?'':'disabled'}>${CATS.map(c=>`<option ${c===x.category?'selected':''}>${c}</option>`).join('')}</select></div>
  <div><label>Round</label><input id="eRound" value="${esc(x.round)}" ${principal?'':'disabled'}></div>
  <div><label>Status</label><select id="eStatus"><option value="open" ${x.status!=='closed'?'selected':''}>Open</option><option value="closed" ${x.status==='closed'?'selected':''}>Closed</option></select></div></div>
  <div class="row"><div><label>Opening time (PKT)</label><input id="eOpen" type="datetime-local" value="${pktInput(x.opensAt)}"></div>
  <div><label>Closing time (PKT)</label><input id="eClose" type="datetime-local" value="${pktInput(x.closesAt)}"></div></div>
  <p><button class="btn alt" onclick="extendClose(1)">Extend closing by 1 day</button>
  <button class="btn alt" onclick="extendClose(2)">Extend closing by 2 days</button>
  <button class="btn alt" onclick="extendClose(7)">Extend closing by 7 days</button></p>
  <label><input type="checkbox" id="eApplyRound" checked style="width:auto"> Apply the same opening/closing time and status to all categories in round ${esc(x.round)}</label><br>
  <button class="btn" onclick="saveTestEdit('${x.id}')">Save changes</button>
  <button class="btn alt" onclick="document.querySelector('#work').innerHTML=''">Cancel</button><div id="em"></div></div>`;
  $('#work').scrollIntoView();
};
window.extendClose=days=>{
  const el=$('#eClose'); const base=el.value?new Date(el.value+':00+05:00'):new Date();
  el.value=pktInput(new Date(base.getTime()+days*864e5).toISOString());
};
window.saveTestEdit=async id=>{
  try{
    const r=await post('/tests/update',{testId:id,name:$('#eName').value,category:$('#eCat').value,round:$('#eRound').value,
      status:$('#eStatus').value,opensAt:fromPktInput($('#eOpen').value),closesAt:fromPktInput($('#eClose').value),
      applyToRound:$('#eApplyRound').checked});
    msg($('#em'),'Saved.'+(r.updatedSiblings?' The same timing was also applied to '+r.updatedSiblings+' other categor'+(r.updatedSiblings===1?'y':'ies')+' in this round.':''),true);
    setTimeout(shell,1000);
  }catch(e){msg($('#em'),e.message);}
};
window.deleteTest=async id=>{
  const x=(window._tests||[]).find(t=>t.id===id); if(!x)return;
  if(!confirm('Delete test "'+x.name+'" with its '+x.mcqCount+' paper MCQ(s)?\n\nThe Practice Bank MCQs will not be deleted.'))return;
  try{
    const r=await post('/tests/delete',{testId:id});
    alert('Deleted: '+r.deletedTest); shell();
  }catch(e){
    if(ME.role==='principal'&&(x.attemptCount||0)>0&&confirm(e.message+'\n\nAre you sure you want to delete this test AND its student results? This cannot be undone.')){
      try{const r=await post('/tests/delete',{testId:id,force:true});alert('Deleted: '+r.deletedTest+' ('+r.deletedAttempts+' result(s) also deleted)');shell();}
      catch(e2){alert(e2.message);}
    }else alert(e.message);
  }
};
/* ---- Timer selection (seconds per MCQ) ---- */
const TIMER_PRESETS=[15,20,30,40,45,60,90,120,180,240,300];
const timerLabel=n=>n>=60&&n%60===0?`${n} seconds (${n/60} minute${n===60?'':'s'})`:`${n} seconds`;
const timerOptions=(current,keepLabel)=>{
  const vals=[...new Set([...TIMER_PRESETS,parseInt(current)].filter(n=>Number.isFinite(n)&&n>=15&&n<=600))].sort((a,b)=>a-b);
  return (keepLabel?`<option value="">${esc(keepLabel)}</option>`:'')+vals.map(n=>`<option value="${n}" ${String(n)===String(current)?'selected':''}>${timerLabel(n)}</option>`).join('');
};
window.viewPaper=async id=>{
  const d=await api('/tests/mcqs?testId='+encodeURIComponent(id));
  const counts={}; d.mcqs.forEach(m=>counts[m.subject]=(counts[m.subject]||0)+1);
  $('#work').innerHTML=`<div class="card"><h3>${esc(d.test.name)} — ${d.total} MCQs in paper</h3>
  <p><b>Subject-wise:</b> ${Object.entries(counts).map(([k,v])=>esc(k)+': '+v).join(' · ')||'No MCQs yet'}</p>
  <div class="timer-bar"><label>Timer for all MCQs in this paper
  <select id="paperTimer">${timerOptions(60)}</select></label>
  <label>Apply to <select id="paperTimerSubject"><option value="">All subjects</option>${Object.keys(counts).map(k=>`<option>${esc(k)}</option>`).join('')}</select></label>
  <button class="btn" onclick="applyPaperTimer('${id}')">Apply Timer</button>
  <span class="muted">For example, select Biology and 40 seconds. A single MCQ's timer can also be changed below.</span><div id="timerMsg"></div></div>
  ${d.mcqs.map((m,i)=>`<div class="card"><b>Q${i+1}. ${esc(m.subject)} · ${esc(m.chapter)} · ${esc(m.topic)}</b>
  <p>${qesc(m.question)}</p><p>A) ${qesc(m.options.A)}<br>B) ${qesc(m.options.B)}<br>C) ${qesc(m.options.C)}<br>D) ${qesc(m.options.D)}</p>
  <p class="ok"><b>Correct: ${esc(m.correctAnswer)}</b></p>
  <div class="timer-bar"><label>Timer <select id="timer-${m.id}">${timerOptions(m.timerSeconds||60)}</select></label>
  <button class="btn alt" onclick="changeMcqTimer('${m.id}','${id}')">Change Timer</button>
  <button class="btn alt" onclick="removePaperMcq('${m.id}','${id}')">Remove from paper</button></div></div>`).join('')||'<p>No MCQs added yet.</p>'}</div>`;
  $('#work').scrollIntoView();
};
window.changeMcqTimer=async(mcqId,testId)=>{
  const v=$('#timer-'+mcqId).value;
  try{const r=await post('/tests/mcq-timer',{mcqId,timerSeconds:v});
    alert('Timer changed to '+timerLabel(r.timerSeconds)+'.');viewPaper(testId);}
  catch(e){alert(e.message);}
};
window.applyPaperTimer=async testId=>{
  const v=$('#paperTimer').value, subject=$('#paperTimerSubject').value;
  if(!confirm('Set timer to '+timerLabel(parseInt(v))+' for '+(subject?subject+' MCQs':'all MCQs')+' in this paper?'))return;
  try{const r=await post('/tests/mcqs-timer',{testId,timerSeconds:v,subject});
    alert('Timer updated for '+r.updated+' MCQ(s).');viewPaper(testId);}
  catch(e){alert(e.message);}
};
window.removePaperMcq=async(mcqId,testId)=>{if(confirm('Remove this MCQ from paper?')){await post('/tests/remove-mcq',{mcqId});viewPaper(testId);}};
window.createTest=async()=>{try{await post('/tests',{category:$('#tCat').value,round:$('#tRound').value||'R:1',opensAt:fromPktInput($('#tOpen').value),closesAt:fromPktInput($('#tClose').value)});shell();}catch(e){msg($('#m'),e.message);}};
window.importMcqs=async()=>{
  const files=[...$('#mcqFile').files]; if(!files.length)return msg($('#m2'),'Choose files first');
  let total=0;
  for(const f of files){
    const rows=JSON.parse(await f.text()); const list=Array.isArray(rows)?rows:(rows.mcqs||[]);
    for(let i=0;i<list.length;i+=400){
      const r=await post('/import/mcqs',{mcqs:list.slice(i,i+400)}); total+=r.imported;
      $('#m2').innerHTML=`<p class="muted">Importing ${esc(f.name)}… ${Math.min(i+400,list.length)}/${list.length}</p>`;
    }
  }
  msg($('#m2'),'Imported '+total+' MCQs',true);
};

/* ---- Chapter order: Chapter 01, 02, 03 ... (First Year before Second Year) ---- */
const chapKey=c=>{const m=String(c).match(/(First|Second) Year (?:Chapter|Unit) (\d+)|^Chapter (\d+)/);return m?[(m[1]==='Second'?1:0),parseInt(m[2]||m[3])]:[2,999];};
const sortChapters=a=>[...a].sort((x,y)=>{const kx=chapKey(x),ky=chapKey(y);return kx[0]-ky[0]||kx[1]-ky[1]||String(x).localeCompare(String(y));});
const chapLabel=c=>String(c).replace(/(Chapter|Unit) (\d+)(?=:)/,(m,w,n)=>w+' '+String(n).padStart(2,'0'));
const sortTopics=a=>[...a].sort((x,y)=>String(x).localeCompare(String(y),undefined,{numeric:true}));

/* ---- New MDCAT syllabus (PMDC Uniform Curriculum, used 2026): Unit > Topic > Subtopic ----
   Group = [Topic label, year F/S/L/E, book chapter no., subtopic patterns in bank topic names (null = all)].
   E = all English book units. Subtopics are the bank topics under each MDCAT topic. */
const U=(name,groups)=>({name,groups});
const MDCAT_SYLLABUS={
Biology:[
U('Acellular Life',[['Viruses & HIV','F',2,['Structure of Viruses','Viral Replication']]]),
U('Bioenergetics',[['Cellular Respiration','F',6,['Aerobic Respiration','Electron Transport','Anaerobic Respiration']]]),
U('Biological Molecules',[['Biological Molecules','F',4,['Carbohydrates','Lipids','Proteins','Nucleic Acids']]]),
U('Cell Structure & Function',[['Cell & Organelles','F',3,['Prokaryotic','Cell Wall','Plasma Membrane','Membrane Transport','Cytoplasm','Nucleus','Ribosomes','Endoplasmic','Golgi','Lysosomes','Vacuoles','Mitochondria','Chloroplast','Cytoskeleton','Peroxisomes']]]),
U('Coordination & Control',[['Nervous Coordination','S',15,['Basic Elements','Structure of Neuron','Types of Neurons','Reflex Arc','Generation and Transmission','Velocities','Synaptic','Neurotransmitters','Central Nervous','Peripheral Nervous','Divisions of the PNS']],['Endocrine Coordination','S',16,null]]),
U('Enzymes',[['Enzymes','F',5,null]]),
U('Evolution',[['Evolution','S',24,null]]),
U('Reproduction',[['Human Reproduction','S',17,null]]),
U('Support & Movement',[['Skeleton','F',12,['Functions of the Skeleton','Bone and Cartilage','Axial','Joints','Skeletal Disorders']],['Muscles','F',12,['Types of Muscles','Structure of Skeletal','Sliding Filament','Neuromuscular','Muscle Fatigue','Muscular Disorders']]]),
U('Inheritance',[['Inheritance','S',18,null],['Chromosome & Gene','S',19,['Morphology of Chromosomes','Chemical Composition','Concept of Genes']]]),
U('Circulation',[['Heart','F',11,['Blood and Overview','Structure and Functioning of Heart','Circulation of Blood','Control of Heartbeat']],['Blood Vessels & Lymphatic System','F',11,['Blood Vessels','Circulatory Pathways','Blood Pressure','Cardiovascular','Lymphatic']]]),
U('Immunity',[['Immunity','S',21,null]]),
U('Respiration',[['Human Respiration','F',10,null]]),
U('Digestion',[['Human Digestion','F',9,null]]),
U('Homeostasis',[['Homeostasis','S',13,null],['Kidney & Excretion','S',14,null]]),
U('Biotechnology',[['Biotechnology','S',20,null]])],
Chemistry:[
U('Introduction / Fundamental Concepts',[['Stoichiometry & Mole Concept','F',4,null]]),
U('Atomic Structure',[['Atomic Structure','F',2,null]]),
U('Gases',[['Gases','F',5,['5.1 Properties of Gases','5.2 Ideal Gas']]]),
U('Liquids',[['Liquids','F',5,['5.3 Properties of Liquids','5.4 Intermolecular','5.5 Surface Tension','5.6 Viscosity','5.7 Evaporation','5.8 Vapour Pressure','5.9 Boiling Point','5.10 Energetics of Phase']]]),
U('Solid',[['Solids','F',5,['5.11 Solids','5.12 Types of Solids']]]),
U('Chemical Equilibrium',[['Chemical Equilibrium','F',8,null],['Common Ion, Buffer & Solubility Product','F',9,['9.6 Common Ion','9.7 Buffer','9.8 Solubility Product']]]),
U('Reaction Kinetics',[['Reaction Kinetics','F',7,null]]),
U('Thermochemistry & Energetics',[['Chemical Energetics','F',6,['6.1 Enthalpy','6.2 Energy Profile','6.3 Standard Enthalpy','6.4 Bond Energy','6.5 Enthalpy Change of Reaction','6.6 Measurement','6.7 Enthalpy Change and Calorie','6.8 Hess','6.9 Energetics of Solution','6.10 Born-Haber']]]),
U('Electrochemistry',[['Electrochemistry','F',10,['Oxidation, Reduction','Oxidation Number','Disproportionation','Oxidizing Agent','Balancing of Redox','Electrolytic Cell','Redox Reactions in Electrolysis','Mass of a Substance','Avogadro','Electrode Potentials','Standard Hydrogen','Standard Electrode','Electrochemical Cell','Applications of E','Variation of E','Activity Series']]]),
U('Chemical Bonding',[['Chemical Bonding','F',3,null]]),
U('S- and P-Block Elements',[['Periodic Table & Periodic Properties','F',1,null],['Group 2 Elements','S',17,null]]),
U('Transition Elements',[['Transition Metals','S',18,null]]),
U('Fundamental Principles of Organic Chemistry',[['Basics of Organic Chemistry','S',19,null]]),
U('Chemistry of Hydrocarbons',[['Aliphatic Hydrocarbons','F',11,null],['Aromatic Hydrocarbons','S',20,null]]),
U('Alkyl Halides',[['Halogenoalkanes','S',21,['Preparation of Halogenoalkanes','Reactivity of Halogenoalkanes','Reactions of Halogenoalkanes','Examples of Reactions']]]),
U('Alcohols and Phenols',[['Hydroxy Compounds','S',22,null]]),
U('Aldehydes and Ketones',[['Carbonyl Compounds','S',23,['Carbonyl Compounds','Chemistry of Carbonyl','Reactions of Carbonyl']]]),
U('Carboxylic Acids',[['Carboxylic Acids & Derivatives','S',23,['Carboxylic Acids','Reactions of Carboxylic','Relative Acidities','Esters','Acyl Chlorides','Hydrolysis of Acyl']]]),
U('Macromolecules',[['Polymers','S',26,null],['Biochemistry','S',27,null]]),
U('Industrial Chemistry',[['Medicine, Agriculture & Industry','S',32,null]])],
Physics:[
U('Vectors and Equilibrium',[['Vectors & Equilibrium','F',2,['Scalars and Vectors','Vector Addition','Resolution into Components','Resultant','Dot and Cross','Equilibrium of Forces']]]),
U('Force and Motion',[['Force & Motion','F',2,['Displacement, Velocity','Motion Graphs','Equations of Uniformly','Free Fall','Projectile','Newton','Weight, Normal','Connected Bodies','Apparent Weight','Inclined Plane','Momentum and Impulse','Conservation of Momentum','Friction']]]),
U('Work and Energy',[['Work, Energy & Power','F',4,null]]),
U('Rotational and Circular Motion',[['Circular & Rotational Motion','F',3,null]]),
U('Fluid Dynamics',[['Fluid Dynamics','F',5,['Density and Pressure','Pascal','Archimedes','Fluid Flow','Bernoulli','Viscosity']]]),
U('Waves',[['Waves','F',7,['Wave Motion','Speed of Sound','Superposition','Reflection and Refraction of Waves','Stationary Waves','Vibration of Strings','Organ Pipes','Beats','Doppler','Sound Intensity','Diffraction of Waves']],['Simple Harmonic Motion','S',2,null]]),
U('Thermodynamics',[['Heat & Thermodynamics','F',6,null],['Kinetic Theory of Gases','S',1,['Brownian','Kinetic Theory of Gases','Pressure in a Gas','Average Translational']]]),
U('Electrostatics',[['Electrostatics','F',9,['Electric Charge','Coulomb','Electric Field Intensity','Electric Field Lines','Electric Flux','Electric Potential and Potential','Electric Potential Energy','Equipotential','Capacitance','Series and Parallel Capacitors','Energy Stored']],['Capacitors','S',4,null]]),
U('Current Electricity',[['Current Electricity','F',9,['Electric Current','Drift Velocity','Resistance and Resistivity','Temperature Dependence','EMF','Series and Parallel Resistors','Kirchhoff','Wheatstone','Electrical Power']]]),
U('Electromagnetism',[['Electromagnetism','F',10,['Magnetic Field and Magnetic Flux','Magnetic Force','Torque on a Coil','Magnetic Field Due to Currents']]]),
U('Electromagnetic Induction',[['Electromagnetic Induction','F',10,['Electromagnetic Induction','AC Generator, Transformer']]]),
U('Alternating Current',[['Alternating Current','S',5,null]]),
U('Electronics',[['Rectification & Semiconductors','S',5,['Rectification']],['Quantum Basis of Electronics','S',6,['Quantum Theory','Photoelectric']]]),
U('Dawn of Modern Physics',[['Modern Physics','S',6,['Quantum Theory','Photoelectric','Compton','Wave Nature','Wave-Particle','Electron Microscope','Uncertainty']]]),
U('Atomic Spectra',[['Atomic Spectra','S',6,['Atomic Spectra']]]),
U('Nuclear Physics',[['Nuclear Physics','F',12,['Atomic Nucleus','Nuclear Size','Radioactivity','Half-Life','Mass Defect','Nuclear Fission','Nuclear Fusion','Radiation Detection']],['Nuclear Physics (Second Year)','S',7,null]])],
English:[
U('Reading and Thinking Skills',[['Vocabulary in Context','E',0,['Synonym','Antonym']]]),
U('Formal and Lexical Aspect of Language',[['Grammar & Verb Forms','E',0,['Grammar','Verb Correction']]]),
U('Writing Skills',[['Sentence Structure & Errors','E',0,['Find the Error']]])],
'Logical Reasoning':[
U('Critical Thinking',[['Critical Thinking','L',1,['Critical Thinking']],['Classification','L',4,['Classification']],['Syllogism','L',8,['Syllogism']]]),
U('Letter and Symbols Series',[['Letter/Symbols Series','L',2,['Letter/Symbols Series']],['Series','L',1,['Number Series','Letter Series']],['Coding and Decoding','L',2,['Coding']]]),
U('Logical Deductions',[['Logical Deductions','L',3,['Logical Deductions']],['Blood Relations','L',5,['Blood Relations']],['Direction Sense','L',6,['Direction']]]),
U('Logical Problems',[['Logical Problems','L',4,['Logical Problems']],['Ranking and Order','L',7,['Ranking']],['Age and Time','L',9,['Age']]]),
U('Course of Action',[['Course of Action','L',5,['Course of Action']]]),
U('Cause and Effect',[['Cause and Effect','L',6,['Cause and Effect']]])]
};

/* Unit order: First Year units first (in chapter-number order), then Second Year units.
   A mixed unit (First + Second Year) is placed with the First Year units at its First Year chapter. */
const unitYearKey=u=>{
  const ys=u.groups.map(g=>g[1]);
  if(ys.includes('F'))return[0,Math.min(...u.groups.filter(g=>g[1]==='F').map(g=>g[2]||999))];
  if(ys.includes('S'))return[1,Math.min(...u.groups.filter(g=>g[1]==='S').map(g=>g[2]||999))];
  return[2,999];
};
const unitYearLabel=u=>{
  const ys=u.groups.map(g=>g[1]);
  if(ys.includes('F')&&ys.includes('S'))return'First + Second Year';
  if(ys.includes('F'))return'First Year';
  if(ys.includes('S'))return'Second Year';
  return'';
};
const mdcatUnitOrder=subj=>(MDCAT_SYLLABUS[subj]||[]).map((u,i)=>i)
  .sort((a,b)=>{const ka=unitYearKey(MDCAT_SYLLABUS[subj][a]),kb=unitYearKey(MDCAT_SYLLABUS[subj][b]);
    return ka[0]-kb[0]||ka[1]-kb[1]||a-b;});
const mdcatUnitNo=(subj,i)=>mdcatUnitOrder(subj).indexOf(i)+1;
const resolveChapter=(subj,year,num)=>{
  const keys=Object.keys(window._trees[subj]||{});
  if(year==='E')return sortChapters(keys);
  const pre=year==='L'?('Chapter '+num+':'):((year==='F'?'First':'Second')+' Year ');
  return keys.filter(c=>year==='L'?c.startsWith(pre):(c.startsWith(pre)&&new RegExp('(Chapter|Unit) '+num+':').test(c)));
};
const groupSubtopics=(subj,g)=>{
  const out=[];
  for(const ch of resolveChapter(subj,g[1],g[2])){
    for(const tp of sortTopics(Object.keys((window._trees[subj]||{})[ch]||{}))){
      if(!g[3]||g[3].some(p=>tp.toLowerCase().includes(String(p).toLowerCase())))
        out.push({chapter:ch,topic:tp,n:window._trees[subj][ch][tp]});
    }
  }
  return out;
};

window.manualMcq=testId=>{
  $('#work').innerHTML=`<div class="card"><h3>Add Manual MCQ</h3><div class="row">
  <select id="qSubj" onchange="loadChapters('q')"><option value="">Select Subject</option>${allowedSubjects().map(s=>`<option>${s}</option>`).join('')}</select>
  <select id="qCat">${allowedCats().map(c=>`<option>${c}</option>`).join('')}</select>
  <select id="qChap" onchange="loadTopics('q')"><option value="">Select Chapter</option></select><select id="qTopic"><option value="">Select Topic</option></select></div>
  <textarea id="qText" placeholder="Question (equations between $ signs, e.g. $E=mc^{2}$)"></textarea>
  <div class="row"><input id="qA" placeholder="Option A"><input id="qB" placeholder="Option B"><input id="qC" placeholder="Option C"><input id="qD" placeholder="Option D"></div>
  <div class="row"><select id="qAns"><option>A</option><option>B</option><option>C</option><option>D</option></select>
  <label>Timer <select id="qTimer">${timerOptions('','Automatic (60 seconds / Mathematics and Physics 120 seconds)')}</select></label></div>
  <input id="qHint" placeholder="Hint"><textarea id="qExp" placeholder="Explanation"></textarea>
  <button class="btn" onclick="saveManualMcq('${testId||''}')">Save MCQ</button><div id="m3"></div></div>`;
  $('#work').scrollIntoView();
};
window._trees={};
window.loadChapters=async pre=>{
  const subj=$('#'+pre+'Subj').value, chap=$('#'+pre+'Chap'), topic=$('#'+pre+'Topic');
  chap.innerHTML='<option value="">Select Chapter</option>'; topic.innerHTML='<option value="">Select Topic</option>';
  if(!subj)return;
  if(!window._trees[subj]){const d=await api('/practice/meta?subject='+encodeURIComponent(subj));window._trees[subj]=d.tree[subj]||{};}
  chap.innerHTML='<option value="">Select Chapter</option>'+sortChapters(Object.keys(window._trees[subj])).map(c=>`<option value="${esc(c)}">${esc(chapLabel(c))}</option>`).join('');
};
window.loadTopics=pre=>{
  const subj=$('#'+pre+'Subj').value, topic=$('#'+pre+'Topic');
  const chs=pre==='d'?window._pickVals('dChap'):[$('#'+pre+'Chap').value];
  const topics={}; chs.forEach(ch=>Object.assign(topics,(window._trees[subj]||{})[ch]||{}));
  topic.innerHTML='<option value="">Select Topic</option>'+sortTopics(Object.keys(topics)).map(t=>`<option>${esc(t)}</option>`).join('');
};
window.saveManualMcq=async testId=>{try{
  await post('/mcqs',{testId:testId||null,subject:$('#qSubj').value,category:$('#qCat').value,chapter:$('#qChap').value,topic:$('#qTopic').value,
    question:$('#qText').value,optionA:$('#qA').value,optionB:$('#qB').value,optionC:$('#qC').value,optionD:$('#qD').value,
    correctAnswer:$('#qAns').value,timerSeconds:$('#qTimer').value,hint:$('#qHint').value,explanation:$('#qExp').value});
  msg($('#m3'),'MCQ saved',true);setTimeout(shell,700);
}catch(e){msg($('#m3'),e.message);}};
window._pickVals=id=>[...document.querySelectorAll('#'+id+' input:checked')].map(x=>x.value);
window._pickList=items=>items.length?items.map(x=>`<label class="pick-item"><input type="checkbox" value="${esc(x.value)}">${x.n!=null?`<span class="pick-count">${x.n} MCQs</span>`:''}<span>${esc(x.label)}${x.sub?`<br><small class="muted">${esc(x.sub)}</small>`:''}</span></label>`).join(''):'<p class="muted pick-empty">No items available.</p>';
window.clearPick=(id,fn)=>{document.querySelectorAll('#'+id+' input:checked').forEach(x=>x.checked=false);if(fn)window[fn]();};
window.dbSelect=async(testId,category)=>{
  const defMode=/mdcat|nums/i.test(category)?'mdcat':'full';
  window._dbCategory=category;
  try{const d=await api('/practice/meta');window._trees=Object.assign({},d.tree,window._trees);}catch(e){}
  $('#work').innerHTML=`<div class="card"><h3>Select from Database → Scheduled Test</h3>
  <p class="muted">Option 1: <b>MDCAT Syllabus</b> — the complete syllabus arranged by Unit, Topic and Subtopic. Option 2: <b>Full Chapter</b> — complete chapters in order from Chapter 01, followed by Topic and Subtopic.</p>
  <p class="muted">Scroll within each list to view all items. Tick one or more items to select them. If nothing is ticked in a list, all items in that list are included.</p>
  <div class="row">
  <div><label>Syllabus Option</label><select id="dMode" onchange="loadDbUnits()">
    <option value="mdcat" ${defMode==='mdcat'?'selected':''}>1) MDCAT Syllabus (Unit-wise)</option>
    <option value="full" ${defMode==='full'?'selected':''}>2) Full Chapter</option></select></div>
  <div><label>Subject (total MCQs)</label><select id="dSubj" onchange="loadDbUnits()"><option value="">Select Subject</option>${allowedSubjects().map(s=>{const n=Object.values(window._trees[s]||{}).reduce((a,ch)=>a+Object.values(ch).reduce((x,y)=>x+y,0),0);return `<option value="${esc(s)}">${esc(s)} (${n} MCQs)</option>`;}).join('')}</select></div>
  </div>
  <div class="db-grid">
  <div><div class="pick-head"><label id="dUnitLabel">Unit</label><button type="button" class="pick-clear" onclick="clearPick('dChap','loadDbTopics')">Clear</button></div><div id="dChap" class="picklist" onchange="loadDbTopics()"></div></div>
  <div><div class="pick-head"><label>Topic</label><button type="button" class="pick-clear" onclick="clearPick('dTopic','loadDbSubtopics')">Clear</button></div><div id="dTopic" class="picklist" onchange="loadDbSubtopics()"></div></div>
  <div><div class="pick-head"><label>Subtopic</label><button type="button" class="pick-clear" onclick="clearPick('dSubtopic','dbSelInfo')">Clear</button></div><div id="dSubtopic" class="picklist" onchange="dbSelInfo()"></div></div>
  </div><p class="muted" id="dSelInfo"></p><div class="row">
  <div><label>Number of MCQs to show</label><input id="dLimit" type="number" value="200" min="1" max="500"></div>
  <div><label>Search question (optional)</label><input id="dQ" placeholder="Leave empty to show all selected"></div></div>
  <p class="muted" id="dNote"></p>
  <button class="btn" onclick="dbSearch('${testId}','${esc(category)}')">Search</button><div id="dList"></div></div>`;
  $('#work').scrollIntoView();
};
window.loadDbUnits=async()=>{
  const subj=$('#dSubj').value, mode=$('#dMode').value, sel=$('#dChap');
  $('#dTopic').innerHTML=''; $('#dSubtopic').innerHTML=''; $('#dNote').textContent='';
  if(!subj){sel.innerHTML='';return;}
  if(!window._trees[subj]){const d=await api('/practice/meta?subject='+encodeURIComponent(subj));window._trees[subj]=d.tree[subj]||{};}
  if(mode==='mdcat'&&MDCAT_SYLLABUS[subj]){
    $('#dUnitLabel').textContent='MDCAT Unit (First Year, then Second Year)';
    sel.innerHTML=window._pickList(mdcatUnitOrder(subj).map((i,pos)=>{
      const u=MDCAT_SYLLABUS[subj][i];
      const n=u.groups.reduce((a,g)=>a+groupSubtopics(subj,g).reduce((x,y)=>x+y.n,0),0);
      const yr=unitYearLabel(u);
      return {value:String(i),n,label:`Unit ${String(pos+1).padStart(2,'0')}: ${u.name}`,sub:yr};}));
    $('#dNote').textContent=subj==='Logical Reasoning'?'Logical Reasoning is arranged by unit, topic and subtopic. Each unit contains more than 100 MCQs.':'Select a unit to view its topics and subtopics. If no unit is selected, MCQs from the complete subject will be included.';
  }else{
    $('#dUnitLabel').textContent='Full Chapter (in order from Chapter 01)';
    sel.innerHTML=window._pickList(sortChapters(Object.keys(window._trees[subj])).map(c=>{
      const n=Object.values(window._trees[subj][c]).reduce((a,b)=>a+b,0);
      return {value:c,n,label:chapLabel(c)};}));
    $('#dNote').textContent=mode==='mdcat'?'This subject is not part of the MDCAT unit syllabus (Mathematics and Computer Science are ECAT subjects), so the Full Chapter option is shown.':'Select a chapter to view its topics and subtopics. If no subtopic is selected, the complete chapter will be included.';
  }
  loadDbTopics();
};
window._dbGroups=()=>{
  const subj=$('#dSubj').value, mode=$('#dMode').value;
  if(mode==='mdcat'&&MDCAT_SYLLABUS[subj]){
    const units=window._pickVals('dChap').map(v=>parseInt(v));
    const list=units.length?units:mdcatUnitOrder(subj);
    const out=[];
    list.forEach(i=>MDCAT_SYLLABUS[subj][i].groups.forEach((g,j)=>out.push({key:i+'|'+j,unit:i,label:'Unit '+String(mdcatUnitNo(subj,i)).padStart(2,'0')+' · '+g[0],group:g})));
    return out;
  }
  const chs=window._pickVals('dChap');
  const list=chs.length?chs:sortChapters(Object.keys(window._trees[subj]||{}));
  return list.map(ch=>({key:'ch|'+ch,unit:ch,label:chapLabel(ch),chapter:ch}));
};
window.loadDbTopics=()=>{
  const subj=$('#dSubj').value; if(!subj)return;
  const groups=window._dbGroups();
  $('#dTopic').innerHTML=window._pickList(groups.map(g=>{
    let n=0;
    if(g.group)n=groupSubtopics(subj,g.group).reduce((a,x)=>a+x.n,0);
    else n=Object.values(window._trees[subj][g.chapter]||{}).reduce((a,b)=>a+b,0);
    return {value:g.key,n,label:g.label};}));
  loadDbSubtopics();
};
window._dbSelectedGroups=()=>{
  const all=window._dbGroups(), picked=window._pickVals('dTopic');
  return picked.length?all.filter(g=>picked.includes(g.key)):all;
};
window.loadDbSubtopics=()=>{
  const subj=$('#dSubj').value; if(!subj)return;
  const seen=new Map();
  for(const g of window._dbSelectedGroups()){
    const subs=g.group?groupSubtopics(subj,g.group)
      :sortTopics(Object.keys(window._trees[subj][g.chapter]||{})).map(tp=>({chapter:g.chapter,topic:tp,n:window._trees[subj][g.chapter][tp]}));
    subs.forEach(x=>seen.set(x.chapter+'\0'+x.topic,x));
  }
  $('#dSubtopic').innerHTML=window._pickList([...seen.values()].map(x=>
    ({value:JSON.stringify([x.chapter,x.topic]),n:x.n,label:x.topic,sub:chapLabel(x.chapter)})));
  dbSelInfo();
};
window.dbSelInfo=()=>{
  const el=$('#dSelInfo'); if(!el)return;
  const picked=window._pickVals('dSubtopic').map(v=>JSON.parse(v));
  const subj=$('#dSubj').value;
  if(picked.length){const n=picked.reduce((a,p)=>a+(((window._trees[subj]||{})[p[0]]||{})[p[1]]||0),0);
    el.textContent=`Selected subtopics contain ${n} MCQs in total. Search will show up to the number entered above.`;}
  else el.textContent=subj?'No subtopic ticked: Search will include all MCQs of the selected unit/topic.':'';
};
window._dbPairs=()=>{
  const subj=$('#dSubj').value; if(!subj)return [];
  const picked=window._pickVals('dSubtopic').map(v=>JSON.parse(v));
  if(picked.length)return picked;
  const unitPicked=window._pickVals('dChap').length||window._pickVals('dTopic').length;
  if(!unitPicked)return [];
  const seen=new Map();
  for(const g of window._dbSelectedGroups()){
    const subs=g.group?groupSubtopics(subj,g.group)
      :sortTopics(Object.keys(window._trees[subj][g.chapter]||{})).map(tp=>({chapter:g.chapter,topic:tp}));
    subs.forEach(x=>seen.set(x.chapter+'\0'+x.topic,[x.chapter,x.topic]));
  }
  return [...seen.values()];
};
window.dbSearch=async(testId,category)=>{
  const pairs=window._dbPairs();
  const d=await api(`/mcqs/search?category=${encodeURIComponent(category)}&subject=${encodeURIComponent($('#dSubj').value)}&pairs=${encodeURIComponent(JSON.stringify(pairs))}&q=${encodeURIComponent($('#dQ').value)}&limit=${$('#dLimit').value}`);
  // Group by subject/chapter/topic: heading once per topic, then simple
  // numbered statements with options (no repeated chapter/topic per MCQ).
  const groups=[]; const gmap=new Map();
  d.mcqs.forEach(m=>{const k=[m.subject,m.chapter,m.topic].join('\0');
    if(!gmap.has(k)){const g={subject:m.subject,chapter:m.chapter,topic:m.topic,items:[]};gmap.set(k,g);groups.push(g);}
    gmap.get(k).items.push(m);});
  $('#dList').innerHTML=`<p class="muted">${d.total} MCQs found (showing ${d.mcqs.length}). Tick the MCQs to copy. <button class="btn alt" onclick="document.querySelectorAll('.dbpick').forEach(x=>x.checked=true)">Select all shown</button> <button class="btn alt" onclick="document.querySelectorAll('.dbpick').forEach(x=>x.checked=false)">Clear selection</button></p>
  <div class="timer-bar"><label>Timer for ticked MCQs
  <select id="dTimer" onchange="applyDbTimer()">${timerOptions('','Keep each MCQ\'s original timer')}</select></label>
  <span class="muted">For example, tick the Biology MCQs and select 40 seconds. Each MCQ's timer can also be changed individually below before copying.</span></div>
  ${groups.map(g=>`<div class="db-group"><h4 class="db-group-head">${esc(g.subject)} · ${esc(chapLabel(g.chapter))} · ${esc(g.topic)} <span class="pick-count">${g.items.length} MCQs</span></h4>
  ${g.items.map((m,i)=>`<label class="db-mcq"><input type="checkbox" class="dbpick" value="${m.id}">
   <span class="db-mcq-body"><span class="db-q"><b>${i+1}.</b> ${qesc(m.question)}</span>
   <span class="db-opts">${['A','B','C','D'].map(k=>`<span><b>${k})</b> ${qesc((m.options||{})[k]||'')}</span>`).join('')}</span>
   ${m.correctAnswer?`<span class="db-ans">Correct: ${esc(m.correctAnswer)}</span>`:''}
   <span class="db-timer">Timer <select class="dbtimer" data-id="${m.id}" onclick="event.preventDefault();event.stopPropagation()">${timerOptions(m.timerSeconds||60)}</select></span>
   </span></label>`).join('')}</div>`).join('')||'<p class="muted">No MCQs found.</p>'}
  <button class="btn" onclick="dbCopy('${testId}')">Copy ticked MCQs into test</button><div id="m4"></div>`;
};
window.applyDbTimer=()=>{
  const v=$('#dTimer').value; if(!v)return;
  const ticked=[...document.querySelectorAll('.dbpick:checked')].map(x=>x.value);
  document.querySelectorAll('.dbtimer').forEach(sel=>{
    if(!ticked.length||ticked.includes(sel.dataset.id))sel.value=v;
  });
};
window.dbCopy=async testId=>{
  const ids=[...document.querySelectorAll('.dbpick:checked')].map(x=>x.value);
  if(!ids.length)return msg($('#m4'),'Please tick at least one MCQ to copy.');
  const timers={};
  document.querySelectorAll('.dbtimer').forEach(sel=>{if(ids.includes(sel.dataset.id))timers[sel.dataset.id]=sel.value;});
  try{const r=await post('/tests/copy-mcqs',{testId,mcqIds:ids,timers});msg($('#m4'),`Copied ${r.copied}, skipped ${r.skipped}`,true);setTimeout(shell,900);}
  catch(e){msg($('#m4'),e.message);}
};

VIEWS.scheduled=async v=>{
  const t=await api('/tests');
  v.innerHTML=`<div class="card"><h2>Scheduled Test</h2>
  ${t.tests.map(x=>`<p><b>${esc(x.name)}</b> · ${x.mcqCount} MCQs · <b>${testState(x)}</b><br>
  <span class="muted">Open: ${esc(pktShow(x.opensAt))} · Close: ${esc(pktShow(x.closesAt))}</span> ${x.attempted?'· <span class="ok">Attempted</span>':''}
  ${!x.attempted&&x.mcqCount&&testState(x)==='Open'?`<button class="btn" onclick="startScheduled('${x.id}')">Attempt Test</button>`:''}</p>`).join('')||'<p class="muted">No scheduled test yet.</p>'}
  <div id="m"></div></div><div id="run"></div>`;
};
window.startScheduled=async id=>{
  try{const d=await post('/tests/start',{testId:id});
    $('#run').innerHTML=`<div class="card"><p dir="rtl" style="text-align:right;font-size:18px">${esc(d.instructionsUrdu)}</p>
    <label><input type="checkbox" id="agree" style="width:auto"> I have read the instructions / میں نے ہدایات پڑھ لی ہیں</label><br>
    <button class="btn" id="beginBtn" disabled>Start Test</button></div>`;
    $('#agree').onchange=e=>$('#beginBtn').disabled=!e.target.checked;
    $('#beginBtn').onclick=()=>runTest(d.mcqs,d.student,answers=>post('/tests/submit',{testId:id,answers}),true);
  }catch(e){msg($('#m'),e.message);}
};
VIEWS.practice=async v=>{
  const meta=await api('/practice/meta?subject=__none__');
  if(meta.feeLock.locked){v.innerHTML=`<div class="alert">⚠️ ${esc(meta.feeLock.reason)}</div>`;return;}
  const subjects=['Biology','Chemistry','Physics','Mathematics','Computer Science','English','Logical Reasoning'];
  v.innerHTML=`<div class="card"><h2>Practice Test</h2><p class="muted">${meta.total} MCQs in your category. Select subjects, chapters and topics you have prepared. Max 3 attempts per set. Practice cannot be downloaded.</p>
  <h3>Subjects (one or many — combined paper)</h3><div class="checks">${subjects.map(s=>`<label><input type="checkbox" class="pSubj" value="${esc(s)}" onchange="practiceTree()"> ${esc(s)}</label>`).join('')}</div>
  <div id="pTree"></div>
  <label>How many MCQs?</label><input id="pCount" type="number" value="20" min="5" max="200" style="max-width:140px">
  <button class="btn" onclick="startPractice()">Start Practice</button><div id="m"></div></div><div id="run"></div>`;
  window._meta=meta;
};
window.practiceTree=async()=>{
  const sel=[...document.querySelectorAll('.pSubj:checked')].map(x=>x.value);
  for(const s of sel){ if(!window._meta.tree[s]){ const d=await api('/practice/meta?subject='+encodeURIComponent(s)); Object.assign(window._meta.tree,d.tree); } }
  $('#pTree').innerHTML=sel.map(s=>`<details open><summary>${esc(s)}</summary>
    ${sortChapters(Object.keys(window._meta.tree[s])).map(ch=>{const topics=window._meta.tree[s][ch];return `<details><summary><label style="font-weight:700"><input type="checkbox" class="pChap" value="${esc(ch)}" style="width:auto"> ${esc(chapLabel(ch))}</label></summary><div class="checks">${sortTopics(Object.keys(topics)).map(tp=>`<label><input type="checkbox" class="pTopic" value="${esc(tp)}"> ${esc(tp)} (${topics[tp]})</label>`).join('')}</div></details>`;}).join('')}
  </details>`).join('');
};
window.startPractice=async()=>{
  const subjects=[...document.querySelectorAll('.pSubj:checked')].map(x=>x.value);
  const chapters=[...document.querySelectorAll('.pChap:checked')].map(x=>x.value);
  const topics=[...document.querySelectorAll('.pTopic:checked')].map(x=>x.value);
  if(!subjects.length)return msg($('#m'),'Select at least one subject');
  try{const d=await post('/practice/start',{subjects,chapters,topics,count:Number($('#pCount').value)});
    runTest(d.mcqs,d.student,answers=>post('/practice/submit',{sessionId:d.sessionId,answers}),false);
  }catch(e){msg($('#m'),e.message);}
};
/* Timed runner: one MCQ, per-MCQ timer, timeout = unmarked, no back. */
function runTest(mcqs,student,submit,scheduled){
  let i=0;const answers={};let timer=null;
  const run=$('#run')||app;
  function show(){
    if(i>=mcqs.length)return finish();
    const m=mcqs[i];let left=m.timerSeconds||60;
    run.innerHTML=`<div class="watermark">${esc(student.name)} · Roll ${esc(student.rollNumber)}</div>
    <div class="card"><div class="row"><div><b>Q${i+1}/${mcqs.length}</b> · ${esc(m.subject)} · ${esc(m.chapter)} · ${esc(m.topic)}</div>
    <div style="text-align:right" class="timer" id="tm">${left}s</div></div>
    <h3>${qesc(m.question)}</h3>
    ${['A','B','C','D'].map(k=>`<button class="opt" onclick="pick('${k}')"><b>${k})</b> ${qesc(m.options[k])}</button>`).join('')}
    <button class="btn alt" onclick="pick(null)">Skip (unmarked)</button></div>`;
    run.scrollIntoView();
    clearInterval(timer);
    timer=setInterval(()=>{left--;const el=$('#tm');if(el)el.textContent=left+'s';if(left<=0){clearInterval(timer);i++;show();}},1000);
    window.pick=k=>{clearInterval(timer);if(k)answers[m.id]=k;i++;show();};
  }
  async function finish(){
    run.innerHTML='<div class="card">Submitting…</div>';
    try{const d=await submit(answers);showResult(d.attempt,scheduled);}
    catch(e){run.innerHTML=`<div class="card"><p class="err">${esc(e.message)}</p></div>`;}
  }
  show();
}
/* Hint + explanation are shown only after the attempt, in the result / review. */
const hintHtml=d=>`${d.hint?`<div class="hint-box"><b>💡 Hint:</b> ${qesc(d.hint)}</div>`:''}${d.explanation?`<div class="exp-box"><b>Explanation:</b> ${qesc(d.explanation)}</div>`:''}`;
function showResult(a,scheduled,target){
  const run=target||$('#run')||app;
  run.innerHTML=`<div class="card"><h2>Result: ${a.marks}/${a.total}</h2>
  <p>Correct ${a.correct} · Wrong ${a.wrong} · Unmarked ${a.unmarked}</p>
  <p>${Object.entries(a.bySubject||{}).map(([s,x])=>`${esc(s)}: ${x.correct}/${x.total}`).join(' · ')}</p>
  <p class="muted">Review each question below. The hint and explanation are shown after the attempt.</p>
  ${scheduled?`<button class="btn noprint" onclick="printSolved('${a.id}')">Download / Print Solved Paper</button>`:'<p class="muted">Practice review is on screen only — no download.</p>'}
  ${a.detail.map((d,i)=>`<div class="card ${d.status}"><b>Q${i+1}. ${qesc(d.question)}</b><br>
    Your answer: ${d.given||'Unmarked'} · Correct: ${d.correctAnswer} (${qesc(d.options[d.correctAnswer])})<br>
    ${hintHtml(d)}</div>`).join('')}
  ${scheduled?`<div class="card"><h3>Answer Key</h3><p>${a.detail.map((d,i)=>`${i+1}-${d.correctAnswer}`).join(' · ')}</p></div>`:''}
  </div>`;
  run.scrollIntoView();
}
window.printSolved=async id=>{
  const d=await api('/attempts/solved?id='+encodeURIComponent(id));const a=d.attempt;
  const w=window.open('','_blank');
  w.document.write(`<html><head><title>Solved Paper</title><style>body{font-family:sans-serif}.wrong{background:#fee}.unmarked{background:#ffe}div{padding:8px;border-bottom:1px solid #ccc}.hint-box{background:#fffbeb;border:1px solid #f59e0b;border-radius:8px;margin-top:6px}.exp-box{background:#ecfdf5;border:1px solid #6ee7b7;border-radius:8px;margin-top:6px}</style></head><body>
  <h2>TAHIR LMS — Solved Paper</h2><p>${esc(a.testName)} · ${esc(a.studentName)} Roll ${esc(a.rollNumber)} · Marks ${a.marks}/${a.total}</p>
  ${a.detail.map((x,i)=>`<div class="${x.status}"><b>Q${i+1}. ${qesc(x.question)}</b><br>A) ${qesc(x.options.A)} B) ${qesc(x.options.B)} C) ${qesc(x.options.C)} D) ${qesc(x.options.D)}<br>
  Your answer: ${x.given||'Unmarked'} · Correct: ${x.correctAnswer}${hintHtml(x)}</div>`).join('')}
  <h3>Answer Key</h3><p>${a.detail.map((x,i)=>`${i+1}-${x.correctAnswer}`).join(' · ')}</p>
  <script>window.print()<\/script></body></html>`);
  w.document.close();
};
VIEWS.results=async v=>{
  const d=await api('/attempts'); window._attempts=d.attempts;
  let h=`<div class="card" id="resultsCard"><h2>${ME.role==='student'?'My Results — full history':'Results — Attempted Students'}</h2>
  ${ME.role!=='student'?'<p><button class="btn alt" onclick="downloadResultsCsv()">Download Results (CSV / Excel)</button></p><label>Search results</label><input id="rSearch" placeholder="Search by student, roll number or test" oninput="filterResults()">':''}
  <table><tr><th>Test</th><th>Student</th><th>Class</th><th>Marks</th><th>Correct/Wrong/Unmarked</th><th>Date</th><th></th></tr>
  ${d.attempts.map(a=>`<tr data-result-search="${esc((a.testName+' '+a.studentName+' '+a.rollNumber).toLowerCase())}"><td>${esc(a.testName)}</td><td>${esc(a.studentName)} (${esc(a.rollNumber)})</td><td>${esc(a.class||'')}</td><td><b>${a.marks}/${a.total}</b></td>
  <td>${a.correct}/${a.wrong}/${a.unmarked}</td><td>${esc(a.at.slice(0,10))}</td>
  <td><button class="btn alt" onclick="printSolved('${a.id}')">Solved Paper</button>
  ${ME.role==='principal'?`<button class="btn warn" onclick="resetAttempt('${a.id}')">Reset attempt</button>`:''}</td></tr>`).join('')}</table></div>`;
  if(ME.role==='student'){
    const p=await api('/practice/history');
    h+=`<div class="card"><h3>Practice history</h3><p class="muted">Open Review to see the correct answers with hints and explanations.</p>${p.attempts.map(a=>`<p>${esc(a.at.slice(0,10))} — ${a.marks}/${a.total} (Correct ${a.correct}, Wrong ${a.wrong}, Unmarked ${a.unmarked}) <button class="btn alt" onclick="reviewPractice('${a.id}')">Review with Hints</button></p>`).join('')||'<p class="muted">No practice yet</p>'}</div><div id="practiceReview"></div>`;
  }
  v.innerHTML=h;
};
window.reviewPractice=async id=>{const el=$('#practiceReview');try{el.innerHTML='<div class="card">Loading review…</div>';const d=await api('/practice/review?id='+encodeURIComponent(id));showResult(d.attempt,false,el);}catch(e){el.innerHTML=`<div class="card"><p class="err">${esc(e.message)}</p></div>`;}};
window.filterResults=()=>{const q=($('#rSearch').value||'').toLowerCase();document.querySelectorAll('[data-result-search]').forEach(tr=>tr.style.display=tr.dataset.resultSearch.includes(q)?'':'none');};
window.downloadResultsCsv=()=>{
  const rows=[['Test','Category','Roll','Student','Class','Marks','Total','Correct','Wrong','Unmarked','Date']];
  (window._attempts||[]).forEach(a=>rows.push([a.testName,a.category,a.rollNumber,a.studentName,a.class||'',a.marks,a.total,a.correct,a.wrong,a.unmarked,(a.at||'').slice(0,10)]));
  const csv=rows.map(r=>r.map(c=>'"'+String(c??'').replace(/"/g,'""')+'"').join(',')).join('\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));a.download='tahir-lms-results.csv';a.click();URL.revokeObjectURL(a.href);
};
window.resetAttempt=async id=>{if(confirm('Remove this attempt so student can attempt again?')){await post('/attempts/reset',{attemptId:id});shell();}};
boot();

/* ---------- mobile push notifications (top of screen) ---------- */
const urlB64ToUint8=s=>{const p='='.repeat((4-s.length%4)%4);const b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from([...b].map(c=>c.charCodeAt(0)));};
window.enableNotifications=async()=>{
  try{
    if(!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window)){alert('Notifications are not supported in this browser. Please open the LMS in Chrome and add it to the Home screen.');return;}
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){alert('Please tap Allow so TAHIR LMS notifications can appear at the top of your mobile.');return;}
    const reg=await navigator.serviceWorker.ready;
    const {publicKey}=await api('/push/public-key');
    let sub=await reg.pushManager.getSubscription();
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlB64ToUint8(publicKey)});
    await post('/push/subscribe',{subscription:sub.toJSON()});
    const r=await post('/push/test',{});
    alert('Notifications are ON for this mobile. A test notification has been sent.');
    const b=$('#notifBtn');if(b)b.textContent='🔔 Notifications ON';
  }catch(e){alert('Could not enable notifications: '+e.message);}
};
let _notifSeen=new Set(),_notifFirst=true,_notifTimer=null;
async function pollNotifications(){
  if(!ME)return;
  try{
    const d=await api('/notifications');
    for(const n of d.notifications){
      if(_notifSeen.has(n.id))continue; _notifSeen.add(n.id);
      if(!_notifFirst&&'Notification' in window&&Notification.permission==='granted'){
        const reg=await navigator.serviceWorker.ready.catch(()=>null);
        if(reg)reg.showNotification(n.title,{body:n.body,icon:'/icons/icon-192.png?v=6',badge:'/icons/icon-192.png?v=6',tag:n.id,data:{url:n.url||'/'}});
      }
    }
    _notifFirst=false;
  }catch{}
}
function startNotificationPolling(){pollNotifications();if(_notifTimer)clearInterval(_notifTimer);_notifTimer=setInterval(pollNotifications,30000);}
