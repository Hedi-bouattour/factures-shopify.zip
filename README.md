# Factures Shopify - SAFKO TRADING

Charge les commandes Shopify d'une journée et génère les factures PDF
au modèle de la société (une par commande, ZIP ou un seul PDF).

## Structure

- `public/index.html`  interface
- `public/invoice.js`  calculs (TVA, remise, timbre, montant en lettres) + dessin du PDF
- `api/orders.js`      lit les commandes Shopify (le token reste côté serveur)

## 1. Accès Shopify

Crée une app personnalisée pour ta boutique (Dev Dashboard de Shopify) avec le droit
`read_orders` (ajoute `read_all_orders` si tu veux des commandes de plus de 60 jours),
installe-la sur la boutique, puis note :

- soit un token `shpat_...` (si ton app en fournit un)
- soit le Client ID et le Client secret

Si les noms et adresses des clients sortent vides, demande l'accès aux
données client protégées dans la configuration de l'app.

## 2. Hébergement gratuit (Vercel)

1. Mets ce dossier dans un dépôt GitHub (ou utilise `vercel` en ligne de commande).
2. Sur vercel.com : New Project -> importe le dépôt -> Deploy (aucun réglage de build).
3. Settings -> Environment Variables :

| Variable | Valeur |
|---|---|
| `APP_PASSWORD` | un mot de passe de ton choix |
| `SHOPIFY_SHOP` | `ta-boutique.myshopify.com` |
| `SHOPIFY_ACCESS_TOKEN` | le token (ou à la place les deux lignes suivantes) |
| `SHOPIFY_CLIENT_ID` | Client ID |
| `SHOPIFY_CLIENT_SECRET` | Client secret |

4. Redéploie après avoir ajouté les variables.

## Notes

- Le numéro de facture = année + numéro de commande Shopify (ex. 2026/01042).
  Si une commande est annulée, le numéro saute : pour une numérotation
  strictement continue, il faudra stocker un compteur (étape suivante).
- Le M.F du client est lu si la commande contient un attribut nommé `MF`.
- Prix Shopify TTC ou HT : géré automatiquement (champ « taxes incluses »).
- Journée = heure de Tunis.
