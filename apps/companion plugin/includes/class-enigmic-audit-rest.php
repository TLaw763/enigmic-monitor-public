<?php
/**
 * REST API routes for Enigmic Audit Helper.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Enigmic_Audit_REST {

	/**
	 * Register REST routes.
	 */
	public static function register(): void {
		add_action( 'rest_api_init', array( __CLASS__, 'register_routes' ) );
	}

	/**
	 * Register route definitions.
	 */
	public static function register_routes(): void {
		register_rest_route(
			'enigmic/v1',
			'/health',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'health' ),
				'permission_callback' => '__return_true',
			)
		);

		register_rest_route(
			'enigmic/v1',
			'/audit',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( __CLASS__, 'audit' ),
				'permission_callback' => array( __CLASS__, 'permission_check' ),
			)
		);
	}

	/**
	 * Public health check — confirms plugin is installed.
	 *
	 * @return WP_REST_Response
	 */
	public static function health(): WP_REST_Response {
		return new WP_REST_Response(
			array(
				'installed' => true,
				'version'   => ENIGMIC_AUDIT_VERSION,
				'plugin'    => 'enigmic-audit',
			),
			200
		);
	}

	/**
	 * Full audit payload (authenticated).
	 *
	 * @return WP_REST_Response
	 */
	public static function audit(): WP_REST_Response {
		return new WP_REST_Response( Enigmic_Audit_Collector::collect(), 200 );
	}

	/**
	 * Validate API key from request headers.
	 *
	 * @param WP_REST_Request $request Request object.
	 * @return true|WP_Error
	 */
	public static function permission_check( WP_REST_Request $request ) {
		$key = self::extract_api_key( $request );
		if ( ! $key ) {
			return new WP_Error(
				'enigmic_missing_key',
				__( 'Missing API key. Send X-Enigmic-Audit-Key header.', 'enigmic-audit' ),
				array( 'status' => 401 )
			);
		}

		$stored = get_option( 'enigmic_audit_api_key' );
		if ( ! is_string( $stored ) || ! hash_equals( $stored, $key ) ) {
			return new WP_Error(
				'enigmic_invalid_key',
				__( 'Invalid API key.', 'enigmic-audit' ),
				array( 'status' => 403 )
			);
		}

		return true;
	}

	/**
	 * Extract API key from supported headers.
	 *
	 * @param WP_REST_Request $request Request object.
	 */
	private static function extract_api_key( WP_REST_Request $request ): string {
		$key = $request->get_header( 'X-Enigmic-Audit-Key' );
		if ( is_string( $key ) && $key !== '' ) {
			return trim( $key );
		}

		$auth = $request->get_header( 'Authorization' );
		if ( is_string( $auth ) && 0 === strpos( $auth, 'Bearer ' ) ) {
			return trim( substr( $auth, 7 ) );
		}

		return '';
	}
}
