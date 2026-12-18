// =============================================================================
// Ex01 à ex04 – Le chat côté navigateur (jQuery + WebSocket, aucune requête AJAX)
// =============================================================================
//
// QU'EST-CE QU'UN WEBSOCKET ?
//   Avec l'AJAX (voir account.js), le navigateur pose une question au serveur et
//   attend la réponse : le serveur ne peut jamais parler le premier.
//   Un WebSocket est une connexion qui reste OUVERTE tant qu'on est sur la page :
//   le serveur peut nous envoyer quelque chose à tout moment (le message d'un autre
//   utilisateur, une arrivée, un départ...). C'est ce qu'il faut pour un chat.
//   Le sujet interdit l'AJAX pour le chat : tout passe donc par ce WebSocket.
//
// LE TRAJET D'UN MESSAGE (exemple : alice écrit "salut")
//   1. alice valide le formulaire : onMessageFormSubmit() envoie {"message": "salut"}
//      dans le WebSocket.
//   2. Le serveur (ChatConsumer.receive dans chat/consumers.py) l'enregistre en base
//      puis le renvoie à TOUS les navigateurs ouverts sur cette room, alice comprise.
//   3. Chaque navigateur reçoit {"type": "message", "user": "alice", "message": "salut"} :
//      onServerMessage() regarde le "type" et appelle onChatMessageReceived(), qui
//      ajoute la ligne "alice: salut" en bas de la liste.
//
// LES 4 TYPES DE MESSAGES QUE LE SERVEUR NOUS ENVOIE
//   history : les messages à afficher en arrivant (ex02 : les 3 derniers)
//   message : un message écrit par quelqu'un (ex01)
//   system  : "<user> has joined the chat" / "<user> has left the chat" (ex01, ex03)
//   users   : la liste à jour des utilisateurs connectés (ex03)
//
// ET LE RAFRAÎCHISSEMENT (F5) ? (fonctionnalité ajoutée, hors sujet)
//   Un F5 efface la page et ferme le WebSocket. Pour que cela passe inaperçu, on
//   garde une "mémoire de l'onglet" (sessionStorage, effacée à la fermeture de
//   l'onglet) : les lignes affichées, l'id du dernier message vu et un identifiant
//   d'onglet. En se reconnectant, on donne cet identifiant au serveur, qui reconnaît
//   l'onglet : pas de "left"/"joined", on réaffiche les lignes gardées et le serveur
//   n'envoie que les messages arrivés pendant le rechargement.
//
// Rappel jQuery : $('#id') sélectionne l'élément HTML qui a cet id.
//                 $(function () { ... }) exécute le code une fois la page chargée.
// =============================================================================

$(function () {

  // ---------------------------------------------------------------------------
  // 1. Les éléments de la page (voir chat/templates/chat/room.html)
  // ---------------------------------------------------------------------------
  const messagesBox = $('#messages');          // liste des messages (ex04 : taille fixe + scroll)
  const connectedUsersList = $('#user-list');  // liste des connectés (ex03), conteneur séparé
  const messageForm = $('#chat-form');         // formulaire d'envoi
  const messageInput = $('#chat-input');       // champ de saisie du message
  const roomsLink = $('#rooms-link');          // lien "← Rooms" (retour à la liste)

  // Numéro de la room, écrit dans la page par room.html (window.CHAT_ROOM_ID).
  const roomId = window.CHAT_ROOM_ID;


  // ---------------------------------------------------------------------------
  // 2. La mémoire de l'onglet (pour le F5)
  // ---------------------------------------------------------------------------
  // sessionStorage est un petit espace de stockage du navigateur, propre à l'onglet :
  // il survit à un F5 mais disparaît quand on ferme l'onglet. On y range un objet :
  //   {
  //     tabId: "3f9a...",          identifiant de cet onglet (envoyé au serveur)
  //     lastMessageId: 42,         id du dernier message affiché
  //     lines: [ {type: "message", author: "alice", text: "salut"},
  //              {type: "system", text: "bob has joined the chat"}, ... ]
  //   }
  const STORAGE_KEY = 'chat:' + roomId;   // une mémoire par room
  const MAX_SAVED_LINES = 500;            // au-delà, on oublie les plus anciennes lignes

  // Fabrique un identifiant d'onglet aléatoire (24 caractères hexadécimaux).
  function createTabId() {
    const randomBytes = new Uint8Array(12);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(randomBytes);   // vrai hasard, si disponible
    } else {
      for (let i = 0; i < randomBytes.length; i++) {
        randomBytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(randomBytes, function (byte) {
      return byte.toString(16).padStart(2, '0');    // 255 -> "ff", 7 -> "07"
    }).join('');
  }

  // Une mémoire vide (première visite de la room dans cet onglet).
  function createEmptyMemory(tabId) {
    return { tabId: tabId, lastMessageId: 0, lines: [] };
  }

  // Relit la mémoire de l'onglet, ou renvoie null si elle n'existe pas ou est abîmée.
  // try/catch : certains navigateurs (navigation privée...) refusent sessionStorage.
  function loadTabMemory() {
    try {
      const memory = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
      const looksValid = memory &&
        typeof memory.tabId === 'string' &&
        Number.isInteger(memory.lastMessageId) &&
        Array.isArray(memory.lines);
      return looksValid ? memory : null;
    } catch (error) {
      return null;
    }
  }

  function saveTabMemory() {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(tabMemory));
    } catch (error) { /* stockage indisponible : le chat marche quand même */ }
  }

  function forgetTabMemory() {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch (error) { /* rien à faire */ }
  }

  // La mémoire de cet onglet : celle d'avant le F5, ou une nouvelle si on arrive.
  let tabMemory = loadTabMemory() || createEmptyMemory(createTabId());


  // ---------------------------------------------------------------------------
  // 3. Ouverture du WebSocket
  // ---------------------------------------------------------------------------
  // Adresse : ws://<serveur>/ws/chat/<room>/?sid=<identifiant d'onglet>&last=<dernier id vu>
  //   - "ws" en HTTP, "wss" (version chiffrée) en HTTPS ;
  //   - le chemin /ws/chat/<room>/ est déclaré dans chat/routing.py ;
  //   - sid et last servent au serveur à reconnaître un onglet qui vient de faire F5.
  function buildWebSocketUrl() {
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    return protocol + '://' + location.host + '/ws/chat/' + roomId + '/' +
           '?sid=' + tabMemory.tabId + '&last=' + tabMemory.lastMessageId;
  }

  // La connexion s'ouvre dès cette ligne. Le serveur vérifie que l'utilisateur est
  // connecté (sinon il ferme tout de suite) puis envoie l'historique.
  const socket = new WebSocket(buildWebSocketUrl());

  // Envoie un objet JavaScript au serveur (converti en texte JSON).
  function sendToServer(data) {
    if (socket.readyState === WebSocket.OPEN) {   // seulement si la connexion est ouverte
      socket.send(JSON.stringify(data));
    }
  }


  // ---------------------------------------------------------------------------
  // 4. Petites fonctions d'affichage
  // ---------------------------------------------------------------------------

  // Ex04 : descend la barre de scroll tout en bas pour voir les derniers messages.
  // scrollHeight = hauteur totale du contenu, même la partie cachée.
  function scrollToBottom() {
    messagesBox.scrollTop(messagesBox[0].scrollHeight);
  }

  // Affiche une ligne À LA SUITE des autres (jamais de remplacement) :
  // l'ordre du plus ancien (en haut) au plus récent (en bas) est donc respecté.
  //   type "message" -> "alice: salut" (nom en gras)
  //   type "system"  -> "bob has joined the chat" (en gris italique, voir chat.css)
  // .text() affiche le texte tel quel : personne ne peut injecter du HTML.
  function displayLine(line) {
    if (line.type === 'system') {
      messagesBox.append($('<div class="system">').text(line.text));
    } else {
      const authorName = $('<strong>').text(line.author + ': ');
      messagesBox.append($('<div>').append(authorName, document.createTextNode(line.text)));
    }
  }

  // Affiche une ligne ET la garde en mémoire, pour pouvoir la réafficher après un F5.
  // messageId : id du message en base (0 pour les lignes "system", qui n'en ont pas).
  function addLine(line, messageId) {
    tabMemory.lines.push(line);
    if (tabMemory.lines.length > MAX_SAVED_LINES) {
      tabMemory.lines.shift();                     // oublie la plus ancienne
    }
    if (messageId > tabMemory.lastMessageId) {
      tabMemory.lastMessageId = messageId;
    }
    saveTabMemory();
    displayLine(line);
  }

  // Ex03 : remplace toute la liste des connectés par celle reçue du serveur.
  function displayConnectedUsers(usernames) {
    connectedUsersList.empty();
    for (const username of usernames) {
      connectedUsersList.append($('<li>').text(username));
    }
  }


  // ---------------------------------------------------------------------------
  // 5. Ce qui se passe quand le serveur nous envoie quelque chose
  // ---------------------------------------------------------------------------

  // "history" : toujours le PREMIER envoi du serveur après la connexion.
  //   resumed = true  -> c'est un F5 reconnu : on réaffiche ce qui était à l'écran,
  //                      puis serverData.messages = les messages manqués pendant le F5.
  //   resumed = false -> vraie arrivée : on repart d'une mémoire vide (en gardant
  //                      l'identifiant d'onglet), serverData.messages = les 3 derniers (ex02).
  // Dans les deux cas les messages arrivent déjà triés du plus ancien au plus récent.
  function onHistoryReceived(serverData) {
    if (serverData.resumed) {
      tabMemory.lines.forEach(displayLine);
    } else {
      tabMemory = createEmptyMemory(tabMemory.tabId);
    }
    for (const message of serverData.messages) {
      addLine({ type: 'message', author: message.user, text: message.message }, message.id);
    }
    saveTabMemory();
  }

  // "message" : quelqu'un (peut-être nous) a écrit dans la room (ex01).
  function onChatMessageReceived(serverData) {
    addLine({ type: 'message', author: serverData.user, text: serverData.message }, serverData.id);
  }

  // "system" : "<user> has joined the chat" ou "<user> has left the chat" (ex01, ex03).
  function onSystemMessageReceived(serverData) {
    addLine({ type: 'system', text: serverData.message }, 0);
  }

  // "users" : la liste des connectés a changé (ex03).
  function onUserListReceived(serverData) {
    displayConnectedUsers(serverData.users);
  }

  // Quelle fonction appeler pour chaque "type" de message du serveur.
  const HANDLER_BY_MESSAGE_TYPE = {
    history: onHistoryReceived,
    message: onChatMessageReceived,
    system: onSystemMessageReceived,
    users: onUserListReceived,
  };

  // Appelée à CHAQUE envoi du serveur. event.data est du texte JSON, par exemple
  // '{"type": "message", "id": 42, "user": "alice", "message": "salut"}'.
  function onServerMessage(event) {
    const serverData = JSON.parse(event.data);
    const handler = HANDLER_BY_MESSAGE_TYPE[serverData.type];
    if (handler) {
      handler(serverData);
    }
    scrollToBottom();   // ex04 : toujours voir le dernier message
  }

  // La connexion s'est fermée (serveur arrêté, coupure réseau, utilisateur non connecté...).
  // Cette ligne est affichée mais PAS gardée en mémoire : elle ne doit pas réapparaître
  // après un F5.
  function onConnectionClosed() {
    displayLine({ type: 'system', text: 'Connection closed.' });
    scrollToBottom();
  }


  // ---------------------------------------------------------------------------
  // 6. Ce qui se passe quand l'utilisateur agit
  // ---------------------------------------------------------------------------

  // Clic sur "Send" (ou touche Entrée) : on envoie le texte au serveur.
  // Le message ne s'affiche pas tout de suite : il s'affichera quand le serveur nous
  // le renverra (comme à tout le monde), ce qui garantit le même ordre pour tous.
  // event.preventDefault() empêche l'envoi classique du formulaire (rechargement).
  function onMessageFormSubmit(event) {
    event.preventDefault();
    const text = messageInput.val().trim();
    if (text === '') {
      return;   // on n'envoie pas de message vide
    }
    sendToServer({ message: text });
    messageInput.val('');   // vide le champ pour le message suivant
  }

  // Clic sur "← Rooms" : départ volontaire (fonctionnalité ajoutée).
  // On oublie la mémoire de cette room (revenir sera une vraie nouvelle arrivée) et on
  // prévient le serveur, qui annonce alors "left" tout de suite au lieu d'attendre le
  // délai prévu pour les F5. Le navigateur suit ensuite le lien normalement.
  function onRoomsLinkClick() {
    forgetTabMemory();
    sendToServer({ type: 'leave' });
  }

  // Bouton "Précédent" du navigateur : il peut réafficher cette page depuis son cache
  // (event.persisted = true) avec un WebSocket déjà fermé. On recharge alors la page
  // pour se reconnecter proprement.
  function onPageShow(event) {
    if (event.originalEvent && event.originalEvent.persisted) {
      location.reload();
    }
  }


  // ---------------------------------------------------------------------------
  // 7. Branchement : quel événement déclenche quelle fonction
  // ---------------------------------------------------------------------------
  socket.onmessage = onServerMessage;        // le serveur nous envoie quelque chose
  socket.onclose = onConnectionClosed;       // la connexion se ferme
  messageForm.on('submit', onMessageFormSubmit);
  roomsLink.on('click', onRoomsLinkClick);
  $(window).on('pageshow', onPageShow);
});
