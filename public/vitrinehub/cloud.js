/* VitrineHub: camada que liga o painel V15 ao Lovable Cloud. Carregada depois de app.js.
   Só ajusta o que dependia de dados locais: acesso por plano e perfil, cardápio público real,
   logotipo, sessão do usuário e chegada de novos pedidos. */
(function(){
  'use strict';
  const C=window.__vhCloud;if(!C)return;
  const ctx=C.ctx,admin=ctx.isPlatformAdmin;
  const PLATFORM_PAGES=['platform','signups','plans','billing'];
  const ADMIN_PLAN_PAGES=['operations','notifications','logistics','inventory','production','purchases','orders','customers','crm','reports','analytics'];
  const access=()=>{const s=store();return s?ctx.stores[s.id]:null};
  function lockReason(p){
    // Administrador Geral sem lojas: só a Central e o cadastro de estabelecimentos fazem sentido.
    if(admin)return !db.stores.length&&!PLATFORM_PAGES.includes(p)&&p!=='stores'?'Cadastre o primeiro estabelecimento para abrir esta área.':'';
    if(PLATFORM_PAGES.includes(p))return 'Área exclusiva da administração do VitrineHub.';
    const a=access();if(!a)return '';
    if(ADMIN_PLAN_PAGES.includes(p)&&a.plan!=='Administrativo')return 'Disponível no plano Administrativo. Seu plano atual é '+a.plan+'.';
    if(p==='team'&&a.role!=='Administrador da loja')return 'Somente o administrador da loja gerencia a equipe.';
    return '';
  }
  function daysLeft(iso){return Math.max(0,Math.ceil((new Date(iso).getTime()-Date.now())/86400000))}
  function accessLabel(a){
    if(!a)return '';
    if(!a.active)return 'Acesso somente para consulta';
    if(a.subStatus==='Demonstração')return 'Teste grátis: '+daysLeft(a.trialEnd)+' dia(s)';
    return 'Plano '+a.plan;
  }
  function paintChrome(){
    document.querySelectorAll('[data-page]').forEach(b=>{
      const p=b.dataset.page;
      if(!admin&&PLATFORM_PAGES.includes(p)){b.style.display='none';return}
      b.style.opacity=lockReason(p)?'.45':'';
    });
    const pill=document.getElementById('vhAccess'),a=access();
    if(pill){pill.textContent=admin?'Administração VitrineHub':accessLabel(a);pill.className='pill '+(admin||(a&&a.active)?'blue':'red')}
  }
  // Barra superior: situação do plano, conta e saída.
  const actions=document.querySelector('.top-actions');
  if(actions&&!document.getElementById('vhAccess')){
    const pill=document.createElement('span');pill.id='vhAccess';pill.className='pill blue';
    actions.insertBefore(pill,actions.firstChild);
    const out=document.createElement('button');out.type='button';out.className='btn btn-outline btn-sm';out.textContent='Sair';out.title=ctx.email;
    out.onclick=()=>C.signOut();actions.appendChild(out);
    const av=document.getElementById('userAvatar');if(av){av.textContent=(ctx.email||'VH').slice(0,2).toUpperCase();av.title=ctx.email}
  }
  const baseGo=window.go;
  window.go=function(p){const why=lockReason(p);if(why){toast(why);return}return baseGo(p)};
  const baseRender=window.render;
  window.render=function(){
    if(lockReason(page))page=admin?'platform':'dashboard';
    const out=baseRender();paintChrome();
    const a=access(),root=document.getElementById('content');
    if(!admin&&a&&!a.active&&root){
      root.insertAdjacentHTML('afterbegin','<div class="notice" style="background:#fdecec;color:#9b2c2c"><b>Acesso somente para consulta.</b> O período de teste terminou ou há uma mensalidade em atraso há mais de 7 dias. Seus dados estão preservados. Para reativar, faça o pagamento por Pix e fale com o VitrineHub.</div>');
    }
    return out;
  };
  // Planos aprovados são fixos.
  window.planForm=function(){toast('Os planos aprovados são fixos: Simples, WhatsApp e Administrativo.')};
  const basePlans=window.plans;
  window.plans=function(){basePlans();const root=document.getElementById('content');if(!root)return;
    root.querySelectorAll('button').forEach(b=>{if(/planForm\(/.test(b.getAttribute('onclick')||''))b.style.display='none'});
    root.insertAdjacentHTML('beforeend','<div class="notice" style="margin-top:14px"><b>Regras em vigor:</b> 14 dias de teste grátis, tolerância de 7 dias para atraso, cancelamento sem multa com os dados preservados e pagamento por Pix manual. Os limites de cada plano são aplicados no servidor.</div>');
  };
  // "Marcar como pago" mantém a assinatura ativa.
  const baseMark=window.markSubscription;
  window.markSubscription=function(id,status){baseMark(id,status);const x=(db.subscriptions||[]).find(a=>a.id===id);if(x&&x.status==='Pago'){x.status='Ativa';saveDB();render()}};
  // Situação e plano da loja mudam só pela administração do VitrineHub.
  const baseToggleStore=window.toggleStoreStatus;
  window.toggleStoreStatus=function(id){if(!admin){toast('Somente o VitrineHub altera a situação da loja.');return}return baseToggleStore(id)};
  // Formulário da loja: logotipo em imagem e proteção do plano.
  const baseBind=window.bindStoreForm;
  window.bindStoreForm=function(existing){
    baseBind(existing);
    const form=document.getElementById('storeForm');if(!form)return;
    const actionsRow=form.querySelector('.form-actions');
    const field=document.createElement('div');field.className='field full';
    field.innerHTML='<label>Logotipo (imagem JPG, PNG ou WebP)</label><input type="file" id="storeLogoFile" accept="image/jpeg,image/png,image/webp"><small class="muted" id="storeLogoHelp">'+(existing&&existing.logoUrl?'Já existe um logotipo salvo. Envie outro para substituir.':'Opcional. Aparece no cardápio público.')+'</small>';
    form.insertBefore(field,actionsRow);
    let logoData='';
    field.querySelector('input').onchange=e=>{const file=e.target.files[0];if(!file)return;compressProductImage(file).then(d=>{logoData=d;document.getElementById('storeLogoHelp').textContent='Logotipo pronto para salvar.'}).catch(err=>{logoData='';e.target.value='';toast(err.message||'Não foi possível usar esta imagem.')})};
    const submit=form.onsubmit;
    form.onsubmit=function(e){
      const oldPlan=existing&&existing.plan,count=db.stores.length;
      if(existing&&logoData)existing.logoUrl=logoData;
      submit.call(form,e);
      let changed=false;
      if(!existing&&logoData&&db.stores.length>count){db.stores[db.stores.length-1].logoUrl=logoData;changed=true}
      if(existing&&!admin){const st=db.stores.find(x=>x.id===existing.id),sub=(db.subscriptions||[]).find(x=>x.storeId===existing.id);
        if(st&&st.plan!==oldPlan){st.plan=oldPlan;if(sub){sub.plan=oldPlan;sub.amount=(db.plans.find(p=>p.name===oldPlan)||{}).price||sub.amount}changed=true;toast('Para mudar de plano, fale com o VitrineHub.')}}
      if(changed){saveDB();render()}
    };
  };
  // Cardápio público real da loja selecionada.
  window.publicMenu=function(){
    const s=store(),url=location.origin+'/loja/'+encodeURIComponent(s.slug);
    document.getElementById('content').innerHTML=head('VITRINE PÚBLICA','Cardápio da loja','Este é o cardápio que os clientes de '+esc(s.name)+' veem, com os produtos cadastrados no painel.',`<button class="btn btn-outline" onclick="go('settings')">⚙ Configurar loja</button>`)
      +`<div class="notice" style="margin-bottom:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span><b>Endereço público:</b> <a href="${esc(url)}" target="_blank" rel="noopener" style="text-decoration:underline">${esc(url)}</a></span><button class="btn btn-light btn-sm" onclick="vhCopyMenuLink()">Copiar link</button></div>`
      +`<iframe title="Cardápio público de ${esc(s.name)}" src="${esc(url)}" style="width:100%;height:78vh;border:1px solid var(--line);border-radius:16px;background:#fff"></iframe>`;
  };
  window.vhCopyMenuLink=function(){const url=location.origin+'/loja/'+encodeURIComponent(store().slug);if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(url).then(()=>toast('Link do cardápio copiado.')).catch(()=>prompt('Copie o link do cardápio:',url));else prompt('Copie o link do cardápio:',url)};
  // Pedidos feitos no cardápio público chegam sem recarregar a página.
  setInterval(()=>{C.pollOrders().then(list=>{
    const fresh=list.filter(o=>!db.orders.some(x=>x.id===o.id&&x.storeId===o.storeId));
    if(!fresh.length)return;
    fresh.forEach(o=>db.orders.push(o));
    toast(fresh.length===1?'Novo pedido recebido: '+fresh[0].id:fresh.length+' novos pedidos recebidos.');
    if(['orders','operations','dashboard','logistics','platform'].includes(page)&&!document.getElementById('modalBackdrop').classList.contains('show'))render();
  }).catch(()=>{})},20000);
  document.getElementById('activeStore').addEventListener('change',paintChrome);
  if(lockReason(page))page=admin?'platform':'dashboard';
  // O Administrador Geral começa pela Central.
  if(admin)window.go('platform');else render();
})();
