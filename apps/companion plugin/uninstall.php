<?php
/**
 * Cleanup when Enigmic Audit Helper is deleted.
 *
 * @package Enigmic_Audit
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'enigmic_audit_api_key' );
