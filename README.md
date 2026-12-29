# Anvil

A light and dark theme for [Forgejo](https://forgejo.org), with its own sidebar, home page, project board, table and roadmap.

![Home page in the light theme](screenshots/home.png)

![Project board in the dark theme](screenshots/board.png)

| Repository | Search |
| --- | --- |
| [![Files and README of a repository](screenshots/repository.png)](screenshots/repository.png) | [![Search over repositories, issues and projects](screenshots/search.png)](screenshots/search.png) |
| **Issues** | **Organization** |
| [![List of issues with labels and progress](screenshots/issues.png)](screenshots/issues.png) | [![Repositories, members and languages of an organization](screenshots/organization.png)](screenshots/organization.png) |
| **Pull request** | **Review** |
| [![Pull request with its checks, comments and approvals](screenshots/pull-request.png)](screenshots/pull-request.png) | [![Review comments between the changed lines](screenshots/review.png)](screenshots/review.png) |
| **Project table** | **Project roadmap** |
| [![Project as a table](screenshots/table.png)](screenshots/table.png) | [![Project as a roadmap by due date](screenshots/roadmap.png)](screenshots/roadmap.png) |
| **Actions** | **Run** |
| [![Latest runs with their duration and status](screenshots/actions.png)](screenshots/actions.png) | [![Failed run opened at the step that failed](screenshots/run.png)](screenshots/run.png) |

Made for Forgejo 17.0.5. It does not work on Gitea. The theme replaces some of Forgejo's page templates, so remove it or update it before you upgrade Forgejo.

## Install

`CUSTOM` is Forgejo's custom folder, for example `/var/lib/gitea/custom`. Files there with the same name are overwritten.

```sh
export CUSTOM=/var/lib/gitea/custom
export THEME_TOOLS= THEME_ORGANIZATION= THEME_LOGIN_IMAGE=

mkdir -p "$CUSTOM/public/assets/css" "$CUSTOM/templates"
cp css/* "$CUSTOM/public/assets/css/"
cp -R templates/. "$CUSTOM/templates/"
envsubst '$THEME_TOOLS $THEME_ORGANIZATION $THEME_LOGIN_IMAGE' <templates/custom/extra_links.tmpl >"$CUSTOM/templates/custom/extra_links.tmpl"
```

Add the theme to `app.ini` and restart Forgejo. People who already chose a theme keep it until they change it in their settings.

```ini
[ui]
DEFAULT_THEME = anvil-auto
THEMES = anvil-auto,anvil-light,anvil-dark,forgejo-auto,forgejo-light,forgejo-dark
```

## Run

```sh
npm run preview # recreates a local Forgejo with sample data on http://127.0.0.1:3300, needs Docker
```

Sign in as `marina`. The password is `PASSWORD` in `preview/seed.py`.

## Test

```sh
npm ci
npx playwright-core install --only-shell chromium
npm test # needs the preview running
```

## Environment

Theme, all optional:

```sh
THEME_TOOLS=          # links in the sidebar, such as Docs=https://docs.example.com,Chat=https://chat.example.com
THEME_ORGANIZATION=   # organization the sidebar starts with, until you open another
THEME_LOGIN_IMAGE=    # picture beside the sign-in form, such as /assets/img/login.svg
```

Preview, all optional:

```sh
PORT=3300
THEME=anvil-auto
APP_NAME="Forgejo: Beyond coding. We forge."
BRAND=                # folder with logo.svg and other pictures for /assets/img
PASSWORD_LOGIN=true
```

## License

GPL-3.0-or-later. Some templates are changed copies of Forgejo's. The file icons are Microsoft's, under the MIT license in `css/anvil-files.LICENSE.txt`.
