const socket = io();
const $ = id => document.getElementById(id);
let myIndex = null, roomCode = null, isHost = false, state = null, selectedCharacter = null, locked = false;
const characterNames = {raio:"RAIO",brutus:"BRUTUS",sombra:"SOMBRA",luna:"LUNA"};
const colors = {raio:"#36a9e8",brutus:"#d85b55",sombra:"#48a77c",luna:"#a77bd8"};
const moveNames = {cima:"CIMA",baixo:"BAIXO",frente:"FRENTE"};
let anim = "idle", animUntil = 0;

function show(id){$(id).classList.remove("hidden")}
function hide(id){$(id).classList.add("hidden")}
function toast(msg){$("toast").textContent=msg;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2300)}
function setError(msg){$("entryError").textContent=msg}
function getName(){return $("playerName").value.trim() || "Lutador"}

$("createBtn").onclick=()=>{setError("");socket.emit("create-room",{name:getName()})};
$("joinBtn").onclick=()=>{setError("");socket.emit("join-room",{code:$("roomCode").value,name:getName()})};
$("copyCode").onclick=async()=>{try{await navigator.clipboard.writeText(roomCode);toast("Código copiado!")}catch{toast("Código: "+roomCode)}};
$("characterGrid").addEventListener("click",e=>{const card=e.target.closest("[data-character]");if(!card)return;selectedCharacter=card.dataset.character;document.querySelectorAll(".fighter-card").forEach(c=>c.classList.toggle("selected",c===card));socket.emit("choose-character",{character:selectedCharacter});});
$("startBtn").onclick=()=>socket.emit("start-match");
$("moveControls").addEventListener("click",e=>{const btn=e.target.closest("[data-move]");if(!btn||locked||!state)return;socket.emit("submit-move",{move:btn.dataset.move});locked=true;hide("moveControls");show("waiting");$("turnDescription").textContent="Sua escolha está protegida. Aguarde o adversário.";});
$("backLobby").onclick=()=>toast("Para sair da partida, feche esta página.");

socket.on("room-created",d=>{roomCode=d.code;myIndex=d.playerIndex;isHost=true;enterLobby()});
socket.on("joined-room",d=>{roomCode=d.code;myIndex=d.playerIndex;isHost=false;enterLobby()});
socket.on("error-message",setError);
socket.on("move-locked",()=>{locked=true;hide("moveControls");show("waiting")});
socket.on("coin-result",d=>{toast("Deu "+d.face+"! "+(d.firstAttacker===myIndex?"Você começa atacando!":"Seu amigo começa atacando!"));});
socket.on("player-disconnected",()=>toast("Seu adversário desconectou."));
socket.on("state",s=>{state=s;renderState()});

function enterLobby(){hide("entry");show("lobby");$("roomCodeDisplay").textContent=roomCode;toast(isHost?"Sala criada!":"Você entrou na sala!")}
function renderState(){
  if(!state)return;
  if(state.phase==="lobby"){
    show("lobby");hide("game");
    const p0=state.players[0],p1=state.players[1];
    $("p0Name").textContent=p0?.name||"Aguardando...";
    $("p1Name").textContent=p1?.name||"Aguardando amigo...";
    $("p0Character").textContent=p0?.character?characterNames[p0.character]:"Escolhendo personagem";
    $("p1Character").textContent=p1?.character?characterNames[p1.character]:"Aguardando escolha";
    $("startBtn").disabled=!(isHost&&p0?.character&&p1?.character);
    $("startBtn").textContent=isHost?"Iniciar partida":"Aguardando o host iniciar";
    $("lobbyStatus").textContent=(!p1?"Compartilhe o código com seu amigo.":(p0?.character&&p1?.character?"Os dois estão prontos!":"Os dois jogadores devem escolher um personagem."));
  } else {
    hide("lobby");show("game");
    renderGame();
  }
}
function renderGame(){
  const p0=state.players[0],p1=state.players[1];
  $("gameP0").textContent=(p0?.name||"JOGADOR 1").toUpperCase();
  $("gameP1").textContent=(p1?.name||"JOGADOR 2").toUpperCase();
  $("fighter0Name").textContent=characterNames[p0?.character]||"RAIO";
  $("fighter1Name").textContent=characterNames[p1?.character]||"BRUTUS";
  $("hp0Text").textContent=state.hp[0]+" / 10";$("hp1Text").textContent=state.hp[1]+" / 10";
  $("hp0").style.width=(state.hp[0]*10)+"%";$("hp1").style.width=(state.hp[1]*10)+"%";
  $("turn").textContent=state.turn;
  if(state.phase==="finished"){
    hide("moveControls");hide("waiting");
    $("roleBadge").textContent="FIM DE JOGO";
    $("turnTitle").textContent=state.winner==="draw"?"EMPATE!":(state.winner===myIndex?"VOCÊ VENCEU!":"VOCÊ PERDEU!");
    $("turnDescription").textContent="A partida terminou. Atualize a página para criar outra sala.";
    $("arenaMessage").textContent=state.winner==="draw"?"EMPATE":"FIM DE JOGO";
    $("battleLog").textContent=state.lastResult?resultText(state.lastResult):"Partida encerrada.";
    anim=state.winner==="draw"?"idle":(state.winner===myIndex?"victory":"defeat");
    return;
  }
  if(state.phase==="reveal"&&state.lastResult){
    hide("moveControls");hide("waiting");
    $("roleBadge").textContent="JOGADA REVELADA";
    $("turnTitle").textContent=state.lastResult.hit?"GOLPE ACERTOU!":"DEFESA PERFEITA!";
    $("turnDescription").textContent=resultText(state.lastResult);
    $("arenaMessage").textContent=state.lastResult.hit?"IMPACTO!":"BLOQUEADO!";
    $("battleLog").textContent=resultText(state.lastResult);
    anim=state.lastResult.hit?"hurt":"block";
    return;
  }
  const role=state.attacker===myIndex?"ATACANTE":"DEFENSOR";
  $("roleBadge").textContent=role;
  $("roleBadge").className="role-badge "+(role==="DEFENSOR"?"defender":"");
  $("turnTitle").textContent=role==="ATACANTE"?"Escolha seu ataque":"Escolha sua defesa";
  $("turnDescription").textContent="Sua escolha fica escondida até os dois confirmarem.";
  $("arenaMessage").textContent="TURNO "+state.turn;
  $("battleLog").textContent=state.submitted[myIndex]?"Sua jogada está confirmada. Aguardando...":"Escolham sem espiar!";
  if(state.submitted[myIndex]){hide("moveControls");show("waiting");locked=true;}
  else{show("moveControls");hide("waiting");locked=false;}
}
function resultText(r){return `${state.players[r.attacker].name} atacou ${moveNames[r.attackMove]} · ${state.players[r.defender].name} defendeu ${moveNames[r.defendMove]} · ${r.hit?"ACERTO! -1 VIDA":"BLOQUEIO!"}`}

// Original, simple canvas fighters made from geometric pixel-like shapes.
function drawFighter(canvas, character, facing, time){
  const ctx=canvas.getContext("2d");ctx.clearRect(0,0,180,190);
  const color=colors[character]||"#36a9e8";const dark="#22263a";const skin="#f0b88e";
  let bob=Math.sin(time/230)*2, lean=0;
  if(anim==="attack")lean=facing===1?14:-14;
  if(anim==="hurt")lean=facing===1?-9:9;
  if(anim==="victory")bob-=5;
  const px=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(Math.round(x),Math.round(y),w,h)};
  ctx.save();ctx.translate(90+lean,0);ctx.translate(-90,0);
  // legs
  px(61,132+bob,23,38,dark);px(96,132+bob,23,38,dark);
  px(55,164+bob,34,10,color);px(93,164+bob,34,10,color);
  // torso and belt
  px(56,83+bob,68,57,color);px(56,119+bob,68,9,"#f2d27a");px(83,118+bob,12,10,dark);
  // arms
  if(anim==="block"){px(43,76+bob,17,48,skin);px(120,76+bob,17,48,skin);px(38,68+bob,26,15,color);px(116,68+bob,26,15,color)}
  else if(anim==="attack"){px(facing===1?115:30,88+bob,45,17,skin);px(facing===1?145:18,83+bob,20,25,color);px(43,91+bob,17,35,skin)}
  else{px(39,91+bob,20,34,skin);px(121,91+bob,20,34,skin);px(34,119+bob,25,13,color);px(121,119+bob,25,13,color)}
  // head
  px(59,28+bob,62,58,skin);px(55,22+bob,70,19,dark);px(54,32+bob,12,24,dark);px(114,32+bob,12,24,dark);
  // hair accent
  px(66,18+bob,35,9,color);px(58,25+bob,15,8,color);
  // eyes
  px(72,55+bob,7,7,dark);px(103,55+bob,7,7,dark);
  px(82,73+bob,17,4,"#9a4e50");
  // character-specific accent
  if(character==="raio"){px(79,5+bob,22,9,"#f5d65e");px(91,0+bob,8,17,"#fff0a0")}
  if(character==="brutus"){px(48,80+bob,17,18,"#d9a16f");px(116,80+bob,17,18,"#d9a16f")}
  if(character==="sombra"){px(56,20+bob,68,8,"#253c42");px(62,37+bob,56,7,"#b6f0c8")}
  if(character==="luna"){px(60,20+bob,15,12,"#f5dc80");px(105,20+bob,15,12,"#f5dc80")}
  ctx.restore();
}
function animate(){
  const now=performance.now();
  document.querySelectorAll(".fighter canvas").forEach((c,i)=>drawFighter(c,state?.players?.[i]?.character|| (i?"brutus":"raio"),i===0?1:-1,now));
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
