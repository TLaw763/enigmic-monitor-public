<?php
/**
 * Collects read-only WordPress audit data.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Enigmic_Audit_Collector {

	/**
	 * Build the full audit payload.
	 *
	 * @return array<string, mixed>
	 */
  public static function collect(): array {
    if ( function_exists( 'set_time_limit' ) ) {
      @set_time_limit( 90 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged
    }

    if ( ! function_exists( 'get_plugins' ) ) {
			require_once ABSPATH . 'wp-admin/includes/plugin.php';
		}
		if ( ! function_exists( 'get_core_updates' ) ) {
			require_once ABSPATH . 'wp-admin/includes/update.php';
		}

		return array(
			'generated_at' => gmdate( 'c' ),
			'plugin_version' => ENIGMIC_AUDIT_VERSION,
			'core'         => self::collect_core(),
			'php'          => self::collect_php(),
			'theme'        => self::collect_theme(),
			'plugins'      => self::collect_plugins(),
			'mu_plugins'   => self::collect_mu_plugins(),
			'users'        => self::collect_users(),
			'content'      => self::collect_content(),
			'settings'     => self::collect_settings(),
			'security'     => self::collect_security(),
			'cron'         => self::collect_cron(),
			'uploads'      => self::collect_uploads(),
		);
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_core(): array {
		global $wp_version;

		$core_updates = get_core_updates();
		$update       = ( is_array( $core_updates ) && isset( $core_updates[0] ) ) ? $core_updates[0] : null;
		$update_available = is_object( $update ) && ! empty( $update->response ) && 'upgrade' === $update->response;

		return array(
			'version'          => $wp_version,
			'update_available' => $update_available,
			'update_version'   => $update_available && isset( $update->version ) ? $update->version : null,
			'multisite'        => is_multisite(),
			'language'         => get_locale(),
			'home_url'         => home_url( '/' ),
			'site_url'         => site_url( '/' ),
		);
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_php(): array {
		return array(
			'version' => PHP_VERSION,
		);
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_theme(): array {
		$theme        = wp_get_theme();
		$parent       = $theme->parent();
		$theme_updates = get_theme_updates();
		$stylesheet   = $theme->get_stylesheet();
		$needs_update = isset( $theme_updates[ $stylesheet ] );
		$update_version = null;
		if ( $needs_update && isset( $theme_updates[ $stylesheet ]->update['new_version'] ) ) {
			$update_version = $theme_updates[ $stylesheet ]->update['new_version'];
		}

		return array(
			'name'             => $theme->get( 'Name' ),
			'version'          => $theme->get( 'Version' ),
			'stylesheet'       => $stylesheet,
			'template'         => $theme->get_template(),
			'parent'           => $parent ? $parent->get( 'Name' ) : null,
			'update_available' => $needs_update,
			'update_version'   => $update_version,
		);
	}

	/**
	 * @return array<int, array<string, mixed>>
	 */
	private static function collect_plugins(): array {
		$all_plugins     = get_plugins();
		$active_plugins  = (array) get_option( 'active_plugins', array() );
		$plugin_updates  = get_plugin_updates();
		$plugins         = array();

		foreach ( $all_plugins as $file => $data ) {
			$update_version = null;
			if ( isset( $plugin_updates[ $file ] ) ) {
				$update_entry = $plugin_updates[ $file ];
				if ( isset( $update_entry->update->new_version ) ) {
					$update_version = $update_entry->update->new_version;
				}
			}

			$plugins[] = array(
				'file'             => $file,
				'name'             => $data['Name'] ?? $file,
				'version'          => $data['Version'] ?? '',
				'active'           => in_array( $file, $active_plugins, true ),
				'author'           => wp_strip_all_tags( $data['Author'] ?? '' ),
				'update_available' => isset( $plugin_updates[ $file ] ),
				'update_version'   => $update_version,
			);
		}

		usort(
			$plugins,
			static function ( $a, $b ) {
				return strcasecmp( $a['name'], $b['name'] );
			}
		);

		return $plugins;
	}

	/**
	 * @return array<int, array<string, string>>
	 */
	private static function collect_mu_plugins(): array {
		$mu_plugins = get_mu_plugins();
		$result     = array();

		foreach ( $mu_plugins as $file => $data ) {
			$result[] = array(
				'file'    => $file,
				'name'    => $data['Name'] ?? $file,
				'version' => $data['Version'] ?? '',
			);
		}

		return $result;
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_users(): array {
		$counts = count_users();
		$roles  = isset( $counts['avail_roles'] ) ? $counts['avail_roles'] : array();

		return array(
			'total' => isset( $counts['total_users'] ) ? (int) $counts['total_users'] : 0,
			'roles' => array_map( 'intval', $roles ),
		);
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_content(): array {
		$posts    = wp_count_posts( 'post' );
		$pages    = wp_count_posts( 'page' );
		$comments = wp_count_comments();

		return array(
			'posts'    => array(
				'publish' => (int) ( $posts->publish ?? 0 ),
				'draft'   => (int) ( $posts->draft ?? 0 ),
				'pending' => (int) ( $posts->pending ?? 0 ),
			),
			'pages'    => array(
				'publish' => (int) ( $pages->publish ?? 0 ),
				'draft'   => (int) ( $pages->draft ?? 0 ),
				'pending' => (int) ( $pages->pending ?? 0 ),
			),
			'comments' => array(
				'approved' => (int) ( $comments->approved ?? 0 ),
				'pending'  => (int) ( $comments->moderated ?? 0 ),
				'spam'     => (int) ( $comments->spam ?? 0 ),
			),
		);
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_settings(): array {
		return array(
			'permalink_structure' => get_option( 'permalink_structure' ),
			'blog_public'         => (bool) get_option( 'blog_public' ),
			'timezone'            => get_option( 'timezone_string' ) ?: get_option( 'gmt_offset' ),
			'site_title'          => get_bloginfo( 'name' ),
			'tagline'             => get_bloginfo( 'description' ),
		);
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_security(): array {
		return array(
			'wp_debug'              => defined( 'WP_DEBUG' ) && WP_DEBUG,
			'wp_debug_display'      => defined( 'WP_DEBUG_DISPLAY' ) && WP_DEBUG_DISPLAY,
			'wp_debug_log'          => defined( 'WP_DEBUG_LOG' ) && WP_DEBUG_LOG,
			'disallow_file_edit'    => defined( 'DISALLOW_FILE_EDIT' ) && DISALLOW_FILE_EDIT,
			'disallow_file_mods'    => defined( 'DISALLOW_FILE_MODS' ) && DISALLOW_FILE_MODS,
			'force_ssl_admin'       => defined( 'FORCE_SSL_ADMIN' ) && FORCE_SSL_ADMIN,
			'xmlrpc_enabled'        => apply_filters( 'xmlrpc_enabled', true ),
			'file_editor_available' => ! ( defined( 'DISALLOW_FILE_EDIT' ) && DISALLOW_FILE_EDIT ),
		);
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_cron(): array {
		$cron     = _get_cron_array();
		$events   = is_array( $cron ) ? $cron : array();
		$count    = 0;
		$overdue  = 0;
		$now      = time();

		foreach ( $events as $timestamp => $hooks ) {
			if ( ! is_array( $hooks ) ) {
				continue;
			}
			foreach ( $hooks as $hook => $instances ) {
				$count += is_array( $instances ) ? count( $instances ) : 0;
				if ( (int) $timestamp < $now ) {
					$overdue++;
				}
			}
		}

		return array(
			'event_count'  => $count,
			'overdue_hooks' => $overdue,
			'wp_cron_disabled' => defined( 'DISABLE_WP_CRON' ) && DISABLE_WP_CRON,
		);
	}

	/**
	 * @return array<string, mixed>
	 */
	private static function collect_uploads(): array {
		$upload_dir = wp_upload_dir();
		$base       = isset( $upload_dir['basedir'] ) ? $upload_dir['basedir'] : '';

		if ( ! $base || ! is_dir( $base ) ) {
			return array(
				'size_bytes' => null,
				'size_human' => null,
			);
		}

    $size = self::directory_size( $base, 1000 );

		return array(
			'size_bytes' => $size,
			'size_human' => size_format( $size, 2 ),
		);
	}

	/**
	 * Calculate directory size with a file cap to avoid timeouts.
	 *
	 * @param string $directory Directory path.
	 * @param int    $max_files Maximum files to scan.
	 */
	private static function directory_size( string $directory, int $max_files ): int {
		$size  = 0;
		$count = 0;

		try {
			$iterator = new RecursiveIteratorIterator(
				new RecursiveDirectoryIterator( $directory, FilesystemIterator::SKIP_DOTS )
			);

			foreach ( $iterator as $file ) {
				if ( $count >= $max_files ) {
					break;
				}
				if ( $file->isFile() ) {
					$size += (int) $file->getSize();
					$count++;
				}
			}
		} catch ( Exception $e ) { // phpcs:ignore Generic.CodeAnalysis.EmptyStatement.DetectedCatch
			// Return partial size on failure.
		}

		return $size;
	}
}
