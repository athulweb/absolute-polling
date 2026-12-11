(() => {
"use strict";
const $ = s => document.querySelector(s);
const loginPanel=$("#login-panel"), dashboard=$("#dashboard"), loginForm=$("#login-form"), loginError=$("#login-error");
function number(v){return Number(v||0).toLocaleString("en-IN")}
function row(label,count,max,sub=""){
 const pct=max?Math.max(3,Math.round(count/max*100)):0;
 return '<div class="rank-row"><div class="rank-copy"><span>'+label+'</span><strong>'+number(count)+'</strong></div><div class="rank-track"><i style="width:'+pct+'%"></i></div>'+ (sub?'<small>'+sub+'</small>':"") +'</div>';
}
async function load(){
 $("#refresh").disabled=true;
 try{
  const res=await fetch("/api/admin/stats",{credentials:"same-origin",cache:"no-store"});
  if(res.status===401){dashboard.hidden=true;loginPanel.hidden=false;$("#logout").hidden=true;return}
  if(!res.ok)throw new Error("Could not load dashboard data.");
  const d=await res.json();
  $("#registered").textContent=number(d.registered_users);
  $("#visitors").textContent=number(d.unique_visitors);
  $("#today").textContent=number(d.visits_today);
  const countries=d.countries||[], cmax=Math.max(1,...countries.map(x=>Number(x.visitors)));
  $("#countries").innerHTML=countries.length?countries.map(x=>row(escapeHtml(x.country||x.country_code),Number(x.visitors),cmax,x.country_code)).join(""):'<p class="muted">No visitor data yet.</p>';
  const states=d.states||[], smax=Math.max(1,...states.map(x=>Number(x.visitors)));
  $("#states").innerHTML=states.length?states.map(x=>row(escapeHtml(x.state)+', '+escapeHtml(x.country),Number(x.visitors),smax)).join(""):'<p class="muted">No regional data yet.</p>';
  const days=d.daily||[], max=Math.max(1,...days.map(x=>Number(x.visitors)));
  $("#daily").innerHTML=days.length?days.map(x=>'<div class="day"><div class="bar-wrap"><i style="height:'+Math.max(3,Number(x.visitors)/max*100)+'%"></i></div><strong>'+number(x.visitors)+'</strong><span>'+escapeHtml(String(x.date).slice(5))+'</span></div>').join(""):'<p class="muted">No daily data yet.</p>';
  loginPanel.hidden=true;dashboard.hidden=false;$("#logout").hidden=false;
 }catch(e){loginError.textContent=e.message}
 finally{$("#refresh").disabled=false}
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
loginForm.addEventListener("submit",async e=>{
 e.preventDefault();loginError.textContent="";
 const button=loginForm.querySelector("button");button.disabled=true;button.textContent="CHECKING…";
 try{
  const r=await fetch("/api/admin/login",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({password:$("#password").value})});
  const d=await r.json();if(!r.ok)throw new Error(d.error||"Sign-in failed.");
  $("#password").value="";await load();
 }catch(err){loginError.textContent=err.message}
 finally{button.disabled=false;button.textContent="SIGN IN ↗"}
});
$("#refresh").addEventListener("click",load);
$("#logout").addEventListener("click",async()=>{await fetch("/api/admin/stats",{method:"DELETE",credentials:"same-origin"});dashboard.hidden=true;loginPanel.hidden=false;$("#logout").hidden=true});
load();
})();