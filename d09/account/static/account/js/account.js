// =============================================================================
// Ex00 – Connexion / déconnexion en AJAX (jQuery), sans jamais recharger la page
// =============================================================================
//
// QU'EST-CE QUE L'AJAX ICI ?
//   Au lieu de laisser le navigateur envoyer le formulaire (ce qui recharge toute
//   la page), on l'envoie nous-mêmes en arrière-plan avec $.ajax, puis on met à
//   jour UNE PARTIE de la page avec la réponse du serveur.
//
// LE TRAJET D'UNE ACTION (exemple : clic sur "Login")
//   1. L'utilisateur valide le formulaire.
//   2. onLoginFormSubmit() empêche le rechargement et envoie les champs en POST
//      à l'adresse /account/login/ (attribut "action" du formulaire).
//   3. La vue Django login_view (account/views.py) vérifie le login/mot de passe
//      et répond en JSON :
//        - succès (HTTP 200) : {"html": "<h2>Logged as alice</h2> + bouton Logout"}
//        - échec  (HTTP 400) : {"errors": {"__all__": ["Please enter a correct..."]}}
//   4. En cas de succès, replaceAccountContent() remplace le contenu de
//      #account-container par ce HTML. En cas d'échec, showErrors() affiche
//      les messages. Dans les deux cas, la page n'a pas été rechargée.
//
// Le logout (onLogoutClick) et la création de compte (onRegisterFormSubmit)
// suivent exactement le même trajet, vers /account/logout/ et /account/register/.
//
// Rappel jQuery : $('#id') sélectionne l'élément HTML qui a cet id.
//                 $(function () { ... }) exécute le code une fois la page chargée.
// =============================================================================

$(function () {

  // La zone de la page qui change : elle contient soit le formulaire de login,
  // soit "Logged as <user>" + le bouton Logout (voir account.html).
  const accountContainer = $('#account-container');


  // ---------------------------------------------------------------------------
  // 1. Sécurité CSRF : obligatoire pour que Django accepte nos POST
  // ---------------------------------------------------------------------------
  // Django refuse (erreur 403) tout POST qui ne contient pas le "jeton CSRF".
  // Ce jeton est rangé par Django dans un cookie nommé "csrftoken". On le lit et on
  // l'ajoute dans l'en-tête "X-CSRFToken" de chaque requête qui modifie des données.

  // Renvoie la valeur du cookie demandé, ou null s'il n'existe pas.
  // document.cookie ressemble à : "csrftoken=abc123; sessionid=xyz"
  function getCookieValue(cookieName) {
    const allCookies = document.cookie.split(';');
    for (const cookie of allCookies) {
      const trimmedCookie = cookie.trim();
      if (trimmedCookie.startsWith(cookieName + '=')) {
        return decodeURIComponent(trimmedCookie.slice(cookieName.length + 1));
      }
    }
    return null;
  }

  // Méthodes HTTP qui ne font que lire : Django n'exige pas de jeton pour elles.
  const READ_ONLY_METHODS = ['GET', 'HEAD', 'OPTIONS', 'TRACE'];

  // $.ajaxSetup règle des options pour TOUTES les requêtes $.ajax de la page :
  // beforeSend est appelé juste avant chaque envoi.
  // IMPORTANT : on relit le cookie à chaque envoi, car Django CHANGE le jeton à
  // chaque login() et logout(). Le lire une seule fois au chargement faisait
  // échouer le logout qui suit un login (bug corrigé).
  $.ajaxSetup({
    beforeSend: function (request, settings) {
      if (!READ_ONLY_METHODS.includes(settings.type)) {
        request.setRequestHeader('X-CSRFToken', getCookieValue('csrftoken'));
      }
    }
  });


  // ---------------------------------------------------------------------------
  // 2. Petites fonctions d'affichage
  // ---------------------------------------------------------------------------

  // Remplace le contenu de la zone #account-container par le HTML reçu du serveur
  // (ex. : le formulaire disparaît et "Logged as alice" apparaît à sa place).
  function replaceAccountContent(newHtml) {
    accountContainer.html(newHtml);
  }

  // Affiche les erreurs renvoyées par Django dans la zone errorZone.
  // errorsByField a la forme { nom_du_champ: ["message 1", "message 2"], ... }
  // ("__all__" = erreur qui ne concerne pas un champ précis, ex. mauvais mot de passe).
  // .text() (et non .html()) affiche le message tel quel : aucun HTML ne peut être injecté.
  function showErrors(errorZone, errorsByField) {
    errorZone.empty();
    if (!errorsByField) {
      errorZone.text('An error occurred.');   // réponse inattendue (serveur arrêté...)
      return;
    }
    for (const fieldName in errorsByField) {
      for (const message of errorsByField[fieldName]) {
        errorZone.append($('<div>').text(message));
      }
    }
  }

  // Bascule entre le formulaire de login et celui de création de compte.
  // Les deux sont déjà dans la page (_login_form.html) : on cache l'un et on montre
  // l'autre grâce à l'attribut HTML "hidden". Aucune requête au serveur.
  function showRegisterForm() {
    $('#login-box').prop('hidden', true);
    $('#register-box').prop('hidden', false);
  }

  function showLoginForm() {
    $('#register-box').prop('hidden', true);
    $('#login-box').prop('hidden', false);
  }


  // ---------------------------------------------------------------------------
  // 3. Envoi d'un formulaire en AJAX (utilisé par le login ET la création de compte)
  // ---------------------------------------------------------------------------
  // form       : le formulaire HTML à envoyer (élément jQuery)
  // errorZone  : où afficher les erreurs si le serveur refuse
  function sendFormWithAjax(form, errorZone) {
    $.ajax({
      url: form.attr('action'),   // adresse indiquée dans <form action="...">
      type: 'POST',               // le sujet exige la méthode POST
      data: form.serialize(),     // les champs, ex. "username=alice&password=..."

      // Réponse HTTP 200 : le serveur a accepté et renvoie {html: "..."}.
      success: function (serverResponse) {
        replaceAccountContent(serverResponse.html);
      },

      // Réponse en erreur (HTTP 400 = formulaire invalide) : {errors: {...}}.
      // responseJSON est la réponse du serveur déjà convertie en objet JavaScript.
      error: function (failedRequest) {
        const serverResponse = failedRequest.responseJSON;
        showErrors(errorZone, serverResponse && serverResponse.errors);
      }
    });
  }


  // ---------------------------------------------------------------------------
  // 4. Ce qui se passe quand l'utilisateur agit
  // ---------------------------------------------------------------------------

  // Clic sur "Login" (envoi du formulaire de connexion).
  // event.preventDefault() empêche l'envoi classique du formulaire, qui rechargerait la page.
  function onLoginFormSubmit(event) {
    event.preventDefault();
    sendFormWithAjax($(this), $('#form-errors'));
  }

  // Clic sur "Create & login" (envoi du formulaire de création de compte).
  // Si tout va bien, le compte est créé et l'utilisateur est connecté directement.
  function onRegisterFormSubmit(event) {
    event.preventDefault();
    sendFormWithAjax($(this), $('#register-errors'));
  }

  // Clic sur "Logout" : POST vers l'adresse rangée dans l'attribut data-url du bouton.
  // Le serveur déconnecte l'utilisateur et renvoie le formulaire de login à afficher.
  function onLogoutClick(event) {
    event.preventDefault();
    const logoutUrl = $(this).data('url');
    $.ajax({
      url: logoutUrl,
      type: 'POST',
      success: function (serverResponse) {
        replaceAccountContent(serverResponse.html);
      }
    });
  }


  // ---------------------------------------------------------------------------
  // 5. Branchement : quel événement déclenche quelle fonction
  // ---------------------------------------------------------------------------
  // On écoute les événements sur accountContainer (qui reste toujours dans la page)
  // plutôt que sur les boutons eux-mêmes : les boutons et formulaires sont REMPLACÉS
  // à chaque login/logout, donc des écouteurs posés directement dessus seraient perdus.
  // C'est la "délégation d'événement" : on(événement, sélecteur_de_l'élément_visé, fonction).
  accountContainer.on('submit', '#login-form',    onLoginFormSubmit);
  accountContainer.on('submit', '#register-form', onRegisterFormSubmit);
  accountContainer.on('click',  '#logout-btn',    onLogoutClick);
  accountContainer.on('click',  '#show-register', showRegisterForm);
  accountContainer.on('click',  '#show-login',    showLoginForm);
});
