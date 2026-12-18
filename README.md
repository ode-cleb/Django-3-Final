# Django Final – d09

Un seul projet Django (`d09/`) : AJAX (ex00) puis chat Websocket (ex01 → ex04).
Seule librairie JS : jQuery (Bootstrap CSS autorisé par le sujet).

## Lancement
```bash
python -m venv venv && . venv/bin/activate
pip install -r requirement.txt
cd d09
python manage.py migrate        # crée aussi les 3 chatrooms par défaut
python manage.py createsuperuser
python manage.py runserver      # Daphne (ASGI) sert HTTP + websockets
```

* `/account/` : login / logout en AJAX (ex00) ; le bouton « Create user » permet de créer un compte (et de s'y connecter) sans quitter la page
* `/chat/` : liste des 3 chatrooms ; `/chat/<id>/` : le chat (ex01–ex04)
* `/admin/` : admin Django par défaut

Un rafraîchissement de page (F5) dans une room est transparent : pas de « left » ni de nouveau « joined », et la conversation est conservée. Le serveur suit la présence par onglet (identifiant `sid` conservé dans `sessionStorage`), ce qui marche quel que soit l'ordre ancien/nouveau websocket (voir `chat/consumers.py` et `chat/static/chat/js/chat.js`). Un vrai départ est annoncé après un court délai de grâce (`LEAVE_GRACE_SECONDS`, 1 s) ; le clic sur « ← Rooms » est annoncé immédiatement. Un même utilisateur ouvert dans plusieurs onglets n'est annoncé qu'une fois (« joined » au premier onglet, « left » à la fermeture du dernier).

Le channel layer est `InMemoryChannelLayer` (pas de Redis) : à utiliser avec un seul process.

## Tests
```bash
cd d09 && python manage.py test
```

---

# Explication : du sujet au code

Cette partie reprend les consignes du sujet (« Formation Python-Django – 3 Final ») et indique, pour chacune, **quels fichiers et quelles fonctions** y répondent. La dernière partie (H) liste les fonctionnalités ajoutées qui **ne sont pas dans le sujet**, avec leur but et leur mise en place.

Chemins relatifs à `d09/` (le projet Django) ; `account.js` = `account/static/account/js/account.js`, `chat.js` = `chat/static/chat/js/chat.js`.

## A. Consignes générales du sujet

| Consigne | Où / comment |
|---|---|
| Un unique projet Django, sans découpage par exercice ; chaque exercice ajoute une fonctionnalité | Projet `d09/` ; apps `account` (ex00) et `chat` (ex01 à ex04), reliées dans `d09/urls.py` et dans `INSTALLED_APPS` de `d09/settings.py` |
| Projet nommé `d09`, application nommée `account` | `manage.py`, dossier `d09/d09/`, dossier `d09/account/` |
| Seule librairie JavaScript autorisée : jQuery (Bootstrap « possible ») | `account/templates/account/base.html` charge jQuery 3.7.1 et la CSS Bootstrap ; `account.js` et `chat.js` n'utilisent que jQuery et les API natives du navigateur |
| Laisser l'application d'administration par défaut | `django.contrib.admin` dans `settings.py`, route `admin/` dans `d09/urls.py`, `account/admin.py` (`UserAdmin`), `chat/admin.py` |
| Fournir un `requirement.txt` généré par `pip freeze` | `requirement.txt` à la racine du dépôt |
| Rendre le travail sur git, seul le dépôt est évalué | Tout est versionné ; `.gitignore` exclut `db.sqlite3` (recréée par `migrate`) |
| Pas d'arrêt inattendu des fonctions | `ChatConsumer.receive` ignore les données invalides ou vides ; `ChatConsumer.connect` refuse proprement les anonymes ; les vues AJAX sont en `@require_POST` |
| Programmes de test recommandés (non notés) | `account/tests.py`, `chat/tests.py` (`python manage.py test`) |

## B. Exercice 00 – « AJAX my formulah ! » (app `account`)

| Exigence du sujet | Fichiers | Fonctions / éléments |
|---|---|---|
| URL `127.0.0.1:8000/account` renvoyant une page à deux comportements | `d09/urls.py`, `account/urls.py`, `account/views.py` | `path('account/', include('account.urls'))`, `account_view` |
| Non connecté : formulaire de connexion standard (login, mot de passe) | `account/templates/account/_login_form.html`, `account/views.py` | `empty_forms` fournit un `AuthenticationForm` (« c'est cadeau ») |
| Validation du formulaire par **AJAX uniquement**, en **POST** | `account.js`, `account/views.py` | `onLoginFormSubmit` (`preventDefault`) puis `sendFormWithAjax` (`$.ajax` en `POST`) ; `login_view` (`@require_POST`) |
| Formulaire invalide : erreurs affichées sur la page | `account.js`, `account/views.py` | `login_view` renvoie HTTP 400 + `errors` via `errors_response` ; `showErrors` les écrit dans `#form-errors` |
| Formulaire valide : il disparaît et l'autre comportement apparaît, **sans rafraîchir** | `account.js`, `_logged_in.html` | `login_view` appelle `login()` puis renvoie le fragment `_logged_in.html` via `html_response` ; `replaceAccountContent` le place dans `#account-container` |
| Connecté : phrase « Logged as <user> » et bouton Logout | `_logged_in.html`, `account/templates/account/account.html` | `{{ user.username }}`, bouton `#logout-btn` ; `{% if user.is_authenticated %}` choisit le bon fragment |
| Logout par **AJAX en POST** ; phrase et bouton disparaissent, la page change sans rafraîchir | `account.js`, `account/views.py` | `onLogoutClick` (clic sur `#logout-btn`), `logout_view` (`@require_POST`) qui renvoie `_login_form.html` |
| Rafraîchissement manuel : la page retrouve son comportement | `account.html`, `account/views.py` | `account_view` rend le fragment selon la session de l'utilisateur |
| Bootstrap utilisable | `base.html` | CSS Bootstrap (CDN), classes `btn`, `form-label`, etc. |
| *(Support indispensable)* jeton CSRF des POST AJAX | `account.js`, `account/views.py` | `getCookieValue` et `$.ajaxSetup` (`beforeSend`) relisent le cookie `csrftoken` à **chaque** requête, car Django change le jeton à chaque login / logout ; `@ensure_csrf_cookie` sur `account_view` |
| *(Support)* modèle utilisateur | `account/models.py`, `account/migrations/0001_initial.py`, `settings.py` | `CustomUser(AbstractUser)`, `AUTH_USER_MODEL` |

## C. Exercice 01 – Chat de base (app `chat`)

| Exigence du sujet | Fichiers | Fonctions / éléments |
|---|---|---|
| Nouvelle application `chat` | `chat/`, `settings.py` | `INSTALLED_APPS` : `chat`, `channels`, `daphne` |
| Page avec **trois liens** vers trois chatrooms ; **noms en base de données** | `chat/models.py`, `chat/migrations/0002_default_chatrooms.py`, `chat/views.py`, `chat/urls.py`, `chat/templates/chat/room_list.html` | modèle `Chatroom` (champ `name`), `create_rooms` (crée General, Python, Cats), vue `room_list`, boucle `{% for room in rooms %}` |
| Chat avec **jQuery + Websockets**, **pas d'AJAX** | `chat.js`, `chat/consumers.py`, `chat/routing.py`, `d09/asgi.py`, `settings.py` | `new WebSocket(...)` avec `buildWebSocketUrl` ; `ChatConsumer` ; `websocket_urlpatterns` ; `application` (`ProtocolTypeRouter` → `AuthMiddlewareStack` → `URLRouter`) ; `ASGI_APPLICATION`, `CHANNEL_LAYERS` |
| Accessible **uniquement aux utilisateurs connectés** | `chat/views.py`, `chat/consumers.py`, `d09/asgi.py` | `room` (`@login_required`, `LOGIN_URL`) ; `ChatConsumer.connect` ferme si `not self.user.is_authenticated` ; `AuthMiddlewareStack` donne l'utilisateur de la session au websocket |
| Le **nom du chat** apparaît | `chat/templates/chat/room.html` | titre `#room-name` qui affiche `{{ room.name }}` |
| **Plusieurs utilisateurs** peuvent s'y connecter | `chat/consumers.py` | groupe Channels `chat_<id>` : `group_add` dans `connect` |
| Un utilisateur peut **poster** un message | `chat.js`, `chat/consumers.py` | `onMessageFormSubmit` (formulaire `#chat-form`) puis `sendToServer` ; `ChatConsumer.receive` |
| Un message est **visible par tous** les autres de la même room | `chat/consumers.py` | `receive` → `group_send` (`chat.message`) → `chat_message` |
| Affichage de haut en bas, du plus ancien au plus récent, avec le **nom de l'auteur** ; messages jamais remplacés ni réordonnés | `chat.js` | `displayLine` et `addLine` (ajout à la suite uniquement) ; `onChatMessageReceived`, appelée par `onServerMessage` |
| `<username> has joined the chat` pour tous, **y compris lui-même** | `chat/consumers.py`, `chat.js` | `connect` → `group_send` (`chat.system`) → `chat_system` (l'arrivant est déjà dans le groupe) ; `onSystemMessageReceived` |

## D. Exercice 02 – Historique

| Exigence du sujet | Fichiers | Fonctions / éléments |
|---|---|---|
| Conserver les messages d'une room | `chat/models.py`, `chat/consumers.py` | modèle `Message` (`room`, `user`, `content`, `created_at`), `save_message` (appelée par `receive`) |
| Un nouvel arrivant voit les **trois derniers messages**, du plus ancien au plus récent | `chat/consumers.py`, `chat.js` | `HISTORY_SIZE`, `last_messages`, `_serialize` ; `connect` envoie `{"type": "history"}` ; `onHistoryReceived` |
| Uniquement jQuery et Websockets | `chat.js` | aucune requête `$.ajax` dans le chat |

## E. Exercice 03 – Userlist

| Exigence du sujet | Fichiers | Fonctions / éléments |
|---|---|---|
| Liste des utilisateurs connectés, disponible dès l'arrivée (soi-même inclus), qui se met à jour toute seule | `chat/consumers.py`, `chat.js` | `ONLINE` (présence par room / utilisateur), `broadcast_users`, `chat_users` ; `onUserListReceived` et `displayConnectedUsers`, qui reconstruisent `#user-list` |
| Liste **distincte visuellement** de la liste des messages (autre conteneur) | `chat/templates/chat/room.html`, `chat/static/chat/css/chat.css` | `<div id="users">` à côté de `<div id="messages">`, style `#users` |
| À l'arrivée, le nom apparaît chez les autres utilisateurs | `chat/consumers.py` | `connect` appelle `broadcast_users` |
| Au départ : le nom disparaît de la liste **et** `<username> has left the chat` s'affiche à la suite des messages | `chat/consumers.py` | `disconnect`, `finalize_leave` (retire l'utilisateur de `ONLINE`, envoie `chat.system` « left » puis `chat.users`) |

## F. Exercice 04 – Scroll

| Exigence du sujet | Fichiers | Fonctions / éléments |
|---|---|---|
| Liste des messages dans un conteneur de **hauteur et largeur fixes** ; barre de scroll si ça dépasse | `chat/static/chat/css/chat.css` | `#messages { width: 500px; height: 350px; overflow-y: auto; }` |
| La barre de scroll est **toujours en bas** (derniers messages en vue) | `chat.js` | `scrollToBottom` est appelée à la fin de `onServerMessage` et dans `onConnectionClosed` |

## G. Rendu et peer-évaluation

| Consigne | Où / comment |
|---|---|
| Rendre le travail dans le dépôt Git, noms de dossiers et de fichiers conformes | Projet `d09/` avec `account/` et `chat/`, `requirement.txt` et `README.md` à la racine |
| Évaluation sur l'ordinateur du groupe évalué | Section « Lancement » ci-dessus (venv, `pip install -r requirement.txt`, `migrate`, `runserver`) |

## H. Fonctionnalités ajoutées, absentes du sujet

Chaque ligne indique le **but** de la fonctionnalité et sa **mise en place**.

| # | Fonctionnalité | But | Mise en place (fichiers / fonctions) |
|---|---|---|---|
| 1 | Bouton **« Create user »** sur la page de login | Créer facilement des comptes (tester le chat à plusieurs) sans passer par l'admin | `account/forms.py` : `SignUpForm` (`UserCreationForm` rattaché à `CustomUser`, validateurs de mot de passe de `settings.py`) ; `register_view` (`@require_POST`, crée **et connecte** l'utilisateur) ; route `register/` dans `account/urls.py` ; `_login_form.html` (`#register-box`, boutons `#show-register` et `#show-login`) ; `account.js` (`showRegisterForm`, `showLoginForm`, `onRegisterFormSubmit`, qui réutilise `sendFormWithAjax` et `showErrors`) ; bascule par l'attribut `hidden` (fonctionne même sans Bootstrap) |
| 2 | **Rafraîchissement (F5) transparent** | Qu'un F5 ne ressemble pas à un départ suivi d'une arrivée et ne fasse pas perdre la conversation | **Client** (`chat.js`) : `createTabId`, `loadTabMemory`, `saveTabMemory`, `addLine`, `displayLine`, `onHistoryReceived` ; mémoire de l'onglet (`tabMemory`) gardée dans `sessionStorage` ; URL `?sid=…&last=…` construite par `buildWebSocketUrl`. **Serveur** (`consumers.py`) : `query_params` (avec `SID_RE`), présence par onglet `ONLINE[room][user][sid]`, branche « reprise » de `connect` (pas de « joined », message `history` avec `resumed: true`), `messages_after`, id des messages renvoyé par `save_message` |
| 3 | **Délai de grâce** avant « left » | Laisser à une page rechargée le temps de se reconnecter avant d'annoncer un départ | `LEAVE_GRACE_SECONDS`, `PENDING`, `disconnect` (planifie l'annonce), `finalize_leave` (annonce après le délai ; annulable par une reprise) |
| 4 | **« left » immédiat** via le lien « ← Rooms » | Annoncer tout de suite un départ volontaire | `room.html` (`#rooms-link`), `chat.js` (`onRoomsLinkClick` : `forgetTabMemory` puis envoi de `{"type": "leave"}`), `consumers.py` (`receive` positionne `leaving`, `disconnect` n'applique alors aucun délai) |
| 5 | **Plusieurs onglets, une seule présence** | Un même utilisateur ouvert dans deux onglets n'arrive qu'une fois et ne part qu'une fois : « joined » n'est diffusé que pour son premier onglet (un onglet supplémentaire l'affiche seulement chez lui) et « left » seulement à la fermeture du dernier | Un `sid` par onglet dans `ONLINE` ; `connect` (`already_in_room` : `self.send` au lieu de `group_send`), `finalize_leave` (ne fait rien s'il reste un autre onglet) |
| 6 | **Bouton Précédent** sans page morte | Ne pas revenir sur un chat dont le websocket est fermé | `chat.js` : `onPageShow` (`persisted` → `location.reload()`) |
| 7 | **Navigation** entre login et rooms | Circuler sans taper d'URL | Lien « Chat rooms » dans `account.html`, lien « ← Rooms » dans `room.html`, `LOGIN_URL` (redirige les anonymes vers `/account/`), blocs de `base.html` (`extra_css`, `container_width`, `scripts`) |
| 8 | **Rooms et messages dans l'admin** | Ajouter ou modérer des rooms et des messages | `chat/admin.py` (`Chatroom`, `Message`) |
| 9 | **Robustesse et sécurité** | Pas d'injection HTML, pas de plantage sur données invalides, origine du websocket contrôlée | `.text()` dans `chat.js`, `receive` (JSON invalide ou vide ignoré), `AllowedHostsOriginValidator` dans `asgi.py`, validation du `sid`, plafond `MAX_SAVED_LINES` côté client |
| 10 | Message **« Connection closed. »** | Prévenir l'utilisateur d'une coupure | `onConnectionClosed` dans `chat.js` (affiché, non mémorisé) |
| 11 | **Channel layer en mémoire** | Aucun Redis à installer pour la soutenance | `CHANNEL_LAYERS` (`InMemoryChannelLayer`) dans `settings.py` (valable pour un seul processus) |
| 12 | **Tests automatisés** | Non-régression (le sujet les recommande sans les noter) | `account/tests.py` (`AccountAjaxTests`, `RegisterTests`), `chat/tests.py` (`ViewTests`, `ConsumerTests`, `RefreshTests`, fonction `communicator`) |
| 13 | **Commentaires et README** | Comprendre le code | Commentaires en français dans les fichiers ; ce `README.md` |
