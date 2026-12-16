# =============================================================================
# Ex00 – Côté serveur des échanges AJAX de connexion / déconnexion
# =============================================================================
#
# Le JavaScript (static/account/js/account.js) appelle ces vues en POST.
# Elles ne renvoient JAMAIS une page entière, seulement du JSON :
#   - succès : {"html": "..."}   -> morceau de page que le JavaScript affiche
#   - échec  : {"errors": {...}} -> avec le code HTTP 400, pour afficher les erreurs
#
# Seule account_view renvoie une page complète : c'est la page /account/ elle-même,
# affichée au premier chargement et à chaque rafraîchissement manuel (F5).
# =============================================================================

from django.contrib.auth import login, logout
from django.contrib.auth.forms import AuthenticationForm
from django.http import JsonResponse
from django.shortcuts import render
from django.template.loader import render_to_string
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_POST

from .forms import SignUpForm

# Les deux morceaux de page que le JavaScript place dans #account-container.
LOGGED_OUT_TEMPLATE = 'account/_login_form.html'   # formulaires de login et de création
LOGGED_IN_TEMPLATE = 'account/_logged_in.html'     # "Logged as <user>" + bouton Logout


# --- Petites fonctions utilitaires -----------------------------------------------

def empty_forms():
    """Formulaires vides nécessaires au morceau LOGGED_OUT_TEMPLATE.

    auto_id='register_%s' donne aux champs du formulaire de création des ids HTML
    différents de ceux du login (register_username au lieu de id_username) :
    deux éléments d'une même page ne doivent pas avoir le même id.
    """
    return {
        'login_form': AuthenticationForm(),
        'register_form': SignUpForm(auto_id='register_%s'),
    }


def html_response(request, template_name, context=None):
    """Réponse de succès : transforme un template en HTML et l'envoie en JSON
    ({"html": "..."}). Le JavaScript le place dans la page sans la recharger."""
    page_part = render_to_string(template_name, context, request=request)
    return JsonResponse({'html': page_part})


def errors_response(form):
    """Réponse d'échec : code HTTP 400 et erreurs du formulaire en JSON
    ({"errors": {"nom_du_champ": ["message", ...]}}). Le JavaScript les affiche."""
    return JsonResponse({'errors': form.errors}, status=400)


# --- Les vues ------------------------------------------------------------------

@ensure_csrf_cookie   # envoie le cookie "csrftoken" que le JavaScript ajoute à ses POST
def account_view(request):
    """Page /account/ complète. Le template account.html affiche le formulaire de
    login ou "Logged as <user>" selon que l'utilisateur est connecté ou non : c'est
    pourquoi un rafraîchissement manuel retrouve toujours le bon état."""
    return render(request, 'account/account.html', empty_forms())


@require_POST   # le sujet impose POST : toute autre méthode reçoit une erreur 405
def login_view(request):
    """Clic sur "Login". Si le nom et le mot de passe sont corrects, on connecte
    l'utilisateur et on renvoie "Logged as <user>" ; sinon on renvoie les erreurs."""
    login_form = AuthenticationForm(request, data=request.POST)
    if not login_form.is_valid():
        return errors_response(login_form)

    login(request, login_form.get_user())   # ouvre la session de l'utilisateur
    return html_response(request, LOGGED_IN_TEMPLATE)


@require_POST
def logout_view(request):
    """Clic sur "Logout" : ferme la session puis renvoie le formulaire de login."""
    logout(request)
    return html_response(request, LOGGED_OUT_TEMPLATE, empty_forms())


@require_POST
def register_view(request):
    """Clic sur "Create & login" (fonctionnalité ajoutée, hors sujet).
    Si le formulaire est valide, le compte est créé ET l'utilisateur est connecté
    directement ; sinon on renvoie les erreurs (nom déjà pris, mots de passe
    différents ou trop faibles...)."""
    register_form = SignUpForm(request.POST)
    if not register_form.is_valid():
        return errors_response(register_form)

    new_user = register_form.save()   # enregistre le compte en base
    login(request, new_user)
    return html_response(request, LOGGED_IN_TEMPLATE)
