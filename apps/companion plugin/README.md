# Enigmic Audit Helper (WordPress Plugin)

Read-only audit endpoint for **Enigmic Monitor**. Use this when Application Passwords are disabled (e.g. by Wordfence).

## Install on WordPress

1. Zip the `enigmic-audit` folder (the folder itself must be the zip root)
2. In WordPress: **Plugins → Add New → Upload Plugin**
3. Activate **Enigmic Audit Helper**
4. Go to **Tools → Enigmic Audit**
5. Copy the **API Key**

Or upload via SFTP to `wp-content/plugins/enigmic-audit/`.

## Endpoints

| Endpoint | Auth | Description |
|----------|------|-------------|
| `GET /wp-json/enigmic/v1/health` | None | Confirms plugin is installed |
| `GET /wp-json/enigmic/v1/audit` | API key | Full audit payload |

### Authentication

Send the API key in a request header:

```
X-Enigmic-Audit-Key: your-api-key-here
```

Or:

```
Authorization: Bearer your-api-key-here
```

## Use with Enigmic Monitor

1. Run `npm run dev` in the enigmic-monitor project
2. Open http://localhost:3847
3. Enter the site URL
4. Paste the API key in **WordPress API Key** (optional field)
5. Run audit

## Security notes

- The API key is generated on plugin activation
- Regenerate the key anytime from **Tools → Enigmic Audit**
- Revoke access by deactivating the plugin or regenerating the key
- The endpoint is read-only — no write operations

## What gets audited

- Core, PHP, theme, and plugin versions
- Pending updates (core, plugins, theme)
- Inactive plugins
- WP_DEBUG and file editor settings
- Search engine visibility
- User role counts
- Content and comment stats
- Cron health
- Uploads directory size
