(() => {
  const keys={
    name:'pump-radar-profile-name-v1',watch:'pump-radar-watch-v1',alerts:'pump-radar-alerts-v1',
    wallet:'pump-radar-wallet-v1',theme:'pump-radar-theme-v1',accent:'pump-radar-accent-v1'
  };
  const themes = new Set(['schwarz','hell','nacht','wald','violett','eigen']);
  const defaults={name:'',watch:[],alerts:[],wallet:'',theme:'schwarz',accent:'#85dbba'};
  const local=Object.fromEntries(Object.entries(keys).map(([field,key])=>[field,read(key,defaults[field])]));
  const status=$('cloud-status'), reload=$('cloud-reload'), importLocal=$('cloud-import');
  let cloud = null, inFlight = false, dirty = false, conflict = false, retryPending = false, offerImport = false;
  let selectedTheme=local.theme, accent=local.accent;
  const hosted=location.protocol==='https:';

  function theme(value,color) {
    selectedTheme=themes.has(value)?value:defaults.theme;
    accent=typeof color==='string'&&/^#[a-f\d]{6}$/i.test(color)?color:defaults.accent;
    const root=document.documentElement;
    root.dataset.theme=selectedTheme;
    $('theme-choice').value=selectedTheme;$('theme-accent').value=accent;
    if(selectedTheme==='eigen'){
      const rgb=accent.slice(1).match(/../g).map(v=>parseInt(v,16)/255);
      const luminance=rgb.map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
      root.style.setProperty('--accent',accent);
      root.style.setProperty('--accent-text',luminance>.179?'#000':'#fff');
    }else{
      root.style.removeProperty('--accent');
      root.style.removeProperty('--accent-text');
    }
    window.dispatchEvent(new Event('radar-theme'));
  }
  function changeTheme(value,color) {
    theme(value,color);
    if(cloud){
      cloud.profile.theme=selectedTheme;cloud.profile.accent=accent;
      dirty=true;flush();
    }else{
      save(keys.theme,selectedTheme);save(keys.accent,accent);
    }
  }
  $('theme-choice').onchange=event=>changeTheme(event.target.value,accent);
  $('theme-accent').onchange=event=>changeTheme('eigen',event.target.value);
  theme(selectedTheme,accent);

  function apply(profile) {
    $('profile-name').value=profile.name;
    watch.clear();profile.watch.forEach(mint=>watch.add(mint));
    alerts=structuredClone(profile.alerts);
    if(walletAddress!==profile.wallet||!walletLoaded){
      walletGeneration++;walletAddress=profile.wallet;walletLoading=false;walletLoaded=false;
      $('wallet-input').value=walletAddress;$('wallet-clear').hidden=!walletAddress;$('wallet-load').disabled=false;
      $('wallet-status').replaceChildren();$('wallet-summary').replaceChildren();$('wallet-rows').replaceChildren();
      $('wallet-empty').hidden=false;$('wallet-empty').textContent='Lade eine Adresse, um ihre Bestände zu sehen.';
    }
    theme(profile.theme,profile.accent);render();renderProfile();
    if(view==='wallet'&&walletAddress&&!walletLoaded)loadWalletAddress(walletAddress);
  }
  async function flush() {
    if(!cloud||!dirty||inFlight||conflict)return;
    inFlight=true;dirty=false;retryPending=false;reload.hidden=true;
    status.textContent='Kontodaten werden gespeichert …';
    try {
      const r=await fetch('./api/account',{method:'PUT',headers:{'content-type':'application/json'},
        body:JSON.stringify({revision:cloud.revision,profile:cloud.profile}),keepalive:true,
        signal:AbortSignal.timeout(10000)});
      if(r.status===409){
        conflict=true;dirty=true;status.textContent='Dein Konto wurde auf einem anderen Gerät geändert. Lade die Kontodaten neu, bevor du weitermachst.';
        reload.textContent='Kontodaten neu laden';reload.hidden=false;return;
      }
      if(!r.ok)throw Error('Konto nicht erreichbar');
      const result=await r.json();
      cloud.revision=result.revision;
      importLocal.hidden=!offerImport;
      status.textContent='Angemeldet als '+cloud.email+' · Änderungen gespeichert.';
    }catch{
      dirty=true;retryPending=true;
      status.textContent='Änderungen sind noch nicht gespeichert. Prüfe deine Verbindung und versuche es erneut.';
      reload.textContent='Speichern erneut versuchen';reload.hidden=false;
    }finally{
      inFlight=false;
      if(dirty&&!retryPending&&!conflict)flush();
    }
  }
  window.radarCloudSave=(key,value)=>{
    const field=Object.keys(keys).find(f=>keys[f]===key);
    if(!cloud||!field)return false;
    offerImport=false;
    cloud.profile[field]=structuredClone(value);
    dirty=true;flush();return true;
  };
  async function loadAccount() {
    if(!hosted){
      status.textContent='Öffne die veröffentlichte Website, um ein Konto zu erstellen.';
      return;
    }
    status.textContent='Kontostatus wird geprüft …';
    try{
      const r=await fetch('./api/account',{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error('Konto nicht erreichbar');
      const body=await r.json();
      const showAdmin=body.signedIn===true&&body.admin===true;
      $('admin-nav').hidden=!showAdmin;
      $('admin-entry').hidden=!showAdmin;
      if(body.signedIn){
        cloud=body.canRegister===false?null:{email:body.email,revision:body.revision,profile:body.profile??structuredClone(defaults)};
        offerImport=!!cloud&&!body.profile&&JSON.stringify(local)!==JSON.stringify(defaults);
        dirty=false;conflict=false;retryPending=false;reload.hidden=true;
        $('cloud-sign-in').hidden=true;$('cloud-sign-out').hidden=false;
        importLocal.hidden=!offerImport;
        status.textContent='Angemeldet als '+body.email+(cloud?(body.profile?' · Kontodaten geladen.':' · Dein Profil ist bereit.'):' · Neue Profile sind vorübergehend pausiert. Änderungen bleiben in diesem Browser.');
        if(cloud){
          apply(cloud.profile);
          if(!body.profile){
            dirty=true;flush();
            if(view!=='admin'&&typeof $('welcome-profile').showModal==='function')$('welcome-profile').showModal();
          }
        }
      }else{
        if(cloud)apply({...defaults,...local});
        cloud=null;importLocal.hidden=true;
        dirty=false;conflict=false;retryPending=false;reload.hidden=true;
        $('cloud-sign-in').hidden=false;$('cloud-sign-out').hidden=true;
        status.textContent='Melde dich über Cloudflare Access an, um deine Daten geräteübergreifend zu speichern.';
      }
    }catch{
      status.textContent='Der Kontodienst ist gerade nicht erreichbar.';
      reload.textContent='Kontostatus erneut prüfen';reload.hidden=false;
    }
  }
  reload.onclick=()=>{if(retryPending)flush();else loadAccount();};
  importLocal.onclick=()=>{
    if(!cloud||!offerImport||inFlight||conflict)return;
    offerImport=false;
    cloud.profile=structuredClone({...defaults,...local});apply(cloud.profile);dirty=true;flush();
  };
  window.addEventListener('online',()=>{if(retryPending)flush();});
  $('welcome-profile-form').onsubmit=event=>{
    event.preventDefault();
    const name=$('welcome-name').value.trim();
    if(!name)return;
    $('profile-name').value=name;
    save(keys.name,name);
    $('welcome-profile').close();
  };
  loadAccount();

  const adminStatus=$('admin-status'), adminControls=$('admin-controls'), adminSignIn=$('admin-sign-in');
  const adminChoice=$('admin-registration'), adminSave=$('admin-save');
  let accountPage=0, accountsRequest=0;
  const seenDate=new Intl.DateTimeFormat('de-DE',{dateStyle:'medium',timeStyle:'short'});
  const accountStatus=$('admin-accounts-status'), prevAccounts=$('admin-accounts-prev'), nextAccounts=$('admin-accounts-next');
  async function loadAdminAccounts(page=0){
    const run=++accountsRequest;
    accountStatus.textContent='Konten werden geladen …';
    prevAccounts.disabled=true;nextAccounts.disabled=true;
    try {
      const r=await fetch('./api/admin/accounts?page='+page,{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error('Kontoliste nicht verfügbar');
      const data=await r.json();
      if(run!==accountsRequest)return;
      accountPage=data.page;
      $('admin-accounts-rows').replaceChildren(...data.accounts.map(account=>{
        const row=el('tr');
        row.append(el('td',account.name||'–'),el('td',account.email),el('td',seenDate.format(new Date(account.first_seen))),el('td',seenDate.format(new Date(account.last_seen))));
        return row;
      }));
      accountStatus.textContent=data.total ? integer(data.total)+' Konten · Seite '+(accountPage+1) : 'Noch keine Anmeldungen erfasst.';
      prevAccounts.disabled=accountPage===0;
      nextAccounts.disabled=(accountPage+1)*data.limit>=data.total;
    }catch{if(run===accountsRequest)accountStatus.textContent='Die Kontoliste konnte nicht geladen werden.';}
  }
  $('admin-accounts-refresh').onclick=()=>loadAdminAccounts(0);
  prevAccounts.onclick=()=>loadAdminAccounts(accountPage-1);
  nextAccounts.onclick=()=>loadAdminAccounts(accountPage+1);
  async function openAdmin() {
    adminControls.hidden=true;adminSignIn.hidden=true;
    if(!hosted){adminStatus.textContent='Öffne das Admin-Panel auf der veröffentlichten Website.';return;}
    adminStatus.textContent='Berechtigung wird geprüft …';
    try {
      const r=await fetch('./api/admin',{cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(r.status===401){adminStatus.textContent='Melde dich mit dem Admin-Konto an.';adminSignIn.hidden=false;return;}
      if(r.status===403){adminStatus.textContent='Dieses Konto hat keinen Admin-Zugriff. Du kannst dein Konto abmelden und das Admin-Konto verwenden.';return;}
      if(!r.ok)throw Error('Admin-Dienst nicht erreichbar');
      const data=await r.json();
      $('admin-profile-count').textContent=integer(data.profileCount);
      showRegistration(data.registrationOpen);
      adminControls.hidden=false;adminStatus.textContent='Angemeldet als Finance-Radar-Admin.';
      loadAdminAccounts();
    }catch{adminStatus.textContent='Das Admin-Panel ist vorübergehend nicht erreichbar.';}
  }
  function showRegistration(open) {
    $('admin-registration-state').textContent=open?'Offen':'Pausiert';
    adminChoice.value=open?'open':'closed';
  }
  $('admin-settings').onsubmit=async event=>{
    event.preventDefault();
    adminSave.disabled=true;
    try {
      const r=await fetch('./api/admin',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({registrationOpen:adminChoice.value==='open'}),signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error('Speichern fehlgeschlagen');
      showRegistration((await r.json()).registrationOpen);
      adminStatus.textContent='Registrierungseinstellung gespeichert.';
    }catch{adminStatus.textContent='Die Änderung wurde nicht gespeichert. Versuche es erneut.';}
    finally{adminSave.disabled=false;}
  };
  window.openRadarAdmin=openAdmin;
  if(view==='admin')openAdmin();
})();
