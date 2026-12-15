<?php
/**
 * Plugin Name: Enigmic Audit Helper
 * Description: Read-only audit endpoint for Enigmic Monitor. Exposes plugins, themes, updates, and site health via a revocable API key.
 * Version:     1.0.0
 * Author:      Enigmic
 * Author URI:  https://github.com/TLaw763
 * License:     GPL-2.0-or-later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: enigmic-audit
 * Requires at least: 5.8
 * Requires PHP: 7.4
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'ENIGMIC_AUDIT_VERSION', '1.0.0' );
define( 'ENIGMIC_AUDIT_PLUGIN_FILE', __FILE__ );
define( 'ENIGMIC_AUDIT_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );

require_once ENIGMIC_AUDIT_PLUGIN_DIR . 'includes/class-enigmic-audit-collector.php';
require_once ENIGMIC_AUDIT_PLUGIN_DIR . 'includes/class-enigmic-audit-rest.php';
require_once ENIGMIC_AUDIT_PLUGIN_DIR . 'includes/class-enigmic-audit-admin.php';

/**
 * Bootstrap plugin components.
 */
function enigmic_audit_init(): void {
	Enigmic_Audit_REST::register();
	if ( is_admin() ) {
		Enigmic_Audit_Admin::register();
	}
}
add_action( 'plugins_loaded', 'enigmic_audit_init' );

/**
 * Generate API key on activation.
 */
function enigmic_audit_activate(): void {
	if ( ! get_option( 'enigmic_audit_api_key' ) ) {
		update_option( 'enigmic_audit_api_key', wp_generate_password( 32, false ) );
	}
}
register_activation_hook( __FILE__, 'enigmic_audit_activate' );
