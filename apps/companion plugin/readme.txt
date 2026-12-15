=== Enigmic Audit Helper ===
Contributors: enigmic
Tags: audit, security, monitoring, enigmic
Requires at least: 5.8
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Read-only audit endpoint for Enigmic Monitor — plugins, themes, updates, and site health.

== Description ==

Enigmic Audit Helper exposes a secure, read-only REST API for Enigmic Monitor to perform deep WordPress audits without Application Passwords.

**What it reports:**
* WordPress core version and pending updates
* Active/inactive plugins with update status
* Active theme and parent theme
* Must-use plugins
* User counts by role (no personal data)
* Content stats (posts, pages, comments)
* Security flags (WP_DEBUG, file editor, XML-RPC)
* Cron health
* Uploads directory size

**Authentication:** Revocable API key via `X-Enigmic-Audit-Key` header.

== Installation ==

1. Upload the `enigmic-audit` folder to `/wp-content/plugins/`
2. Activate the plugin through the 'Plugins' menu
3. Go to Tools → Enigmic Audit and copy your API key
4. Paste the key into Enigmic Monitor when scanning the site

== Frequently Asked Questions ==

= Does this work with Wordfence? =

Yes. Unlike Application Passwords, this uses a dedicated API key and custom endpoint that Wordfence typically allows.

= Is it read-only? =

Yes. The audit endpoint only collects and returns data — it cannot modify your site.

== Changelog ==

= 1.0.0 =
* Initial release
