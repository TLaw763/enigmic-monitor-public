<?php
/**
 * Admin settings page for Enigmic Audit Helper.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Enigmic_Audit_Admin {

	/**
	 * Register admin hooks.
	 */
	public static function register(): void {
		add_action( 'admin_menu', array( __CLASS__, 'add_menu' ) );
		add_action( 'admin_post_enigmic_audit_regenerate_key', array( __CLASS__, 'regenerate_key' ) );
	}

	/**
	 * Add settings page under Tools.
	 */
	public static function add_menu(): void {
		add_management_page(
			__( 'Enigmic Audit', 'enigmic-audit' ),
			__( 'Enigmic Audit', 'enigmic-audit' ),
			'manage_options',
			'enigmic-audit',
			array( __CLASS__, 'render_page' )
		);
	}

	/**
	 * Render admin page.
	 */
	public static function render_page(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You do not have permission to access this page.', 'enigmic-audit' ) );
		}

		$key           = get_option( 'enigmic_audit_api_key' );
		$health_url    = rest_url( 'enigmic/v1/health' );
		$audit_url     = rest_url( 'enigmic/v1/audit' );
		$regenerated   = isset( $_GET['regenerated'] ) && '1' === $_GET['regenerated']; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Enigmic Audit Helper', 'enigmic-audit' ); ?></h1>

			<?php if ( $regenerated ) : ?>
				<div class="notice notice-success is-dismissible">
					<p><?php esc_html_e( 'API key regenerated. Update Enigmic Monitor with the new key.', 'enigmic-audit' ); ?></p>
				</div>
			<?php endif; ?>

			<p><?php esc_html_e( 'This plugin exposes a read-only audit endpoint for Enigmic Monitor. No Application Passwords required.', 'enigmic-audit' ); ?></p>

			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><?php esc_html_e( 'API Key', 'enigmic-audit' ); ?></th>
					<td>
						<input type="text" readonly class="large-text code" value="<?php echo esc_attr( (string) $key ); ?>" onclick="this.select();" />
						<p class="description"><?php esc_html_e( 'Keep this secret. Paste it into Enigmic Monitor when running a WordPress audit.', 'enigmic-audit' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Health endpoint', 'enigmic-audit' ); ?></th>
					<td><code><?php echo esc_html( $health_url ); ?></code></td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Audit endpoint', 'enigmic-audit' ); ?></th>
					<td><code><?php echo esc_html( $audit_url ); ?></code></td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Auth header', 'enigmic-audit' ); ?></th>
					<td><code>X-Enigmic-Audit-Key: your-api-key</code></td>
				</tr>
			</table>

			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<?php wp_nonce_field( 'enigmic_audit_regenerate_key' ); ?>
				<input type="hidden" name="action" value="enigmic_audit_regenerate_key" />
				<?php submit_button( __( 'Regenerate API Key', 'enigmic-audit' ), 'delete', 'submit', false ); ?>
			</form>

			<h2><?php esc_html_e( 'Setup in Enigmic Monitor', 'enigmic-audit' ); ?></h2>
			<ol>
				<li><?php esc_html_e( 'Start Enigmic Monitor locally (npm run dev).', 'enigmic-audit' ); ?></li>
				<li><?php esc_html_e( 'Enter the site URL and paste the API key above.', 'enigmic-audit' ); ?></li>
				<li><?php esc_html_e( 'Run the audit — deep WordPress checks will run automatically.', 'enigmic-audit' ); ?></li>
			</ol>
		</div>
		<?php
	}

	/**
	 * Regenerate stored API key.
	 */
	public static function regenerate_key(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Unauthorized', 'enigmic-audit' ) );
		}

		check_admin_referer( 'enigmic_audit_regenerate_key' );

		update_option( 'enigmic_audit_api_key', wp_generate_password( 32, false ) );

		wp_safe_redirect(
			add_query_arg(
				array(
					'page'        => 'enigmic-audit',
					'regenerated' => '1',
				),
				admin_url( 'tools.php' )
			)
		);
		exit;
	}
}
