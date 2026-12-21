<?php
/**
 * Plugin Name: Protec CRM lead sender
 * Description: Sends every Gravity Forms submission to the Protec CRM as a new lead.
 * Version: 1.0.0
 *
 * Install: upload this file to wp-content/mu-plugins/ (create the folder if needed),
 * then add these two lines to wp-config.php, above "That's all, stop editing!":
 *
 *   define( 'PROTEC_CRM_INTAKE_URL', 'https://YOUR-CRM-ADDRESS/api/leads/intake' );
 *   define( 'PROTEC_CRM_INTAKE_KEY', 'the LEAD_INTAKE_KEY value from the CRM settings' );
 *
 * Optional: limit it to certain forms, e.g. define( 'PROTEC_CRM_FORM_IDS', '1,3' );
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action( 'gform_after_submission', 'protec_crm_send_lead', 10, 2 );

function protec_crm_send_lead( $entry, $form ) {
	if ( ! defined( 'PROTEC_CRM_INTAKE_URL' ) || ! defined( 'PROTEC_CRM_INTAKE_KEY' ) ) {
		return;
	}
	if ( defined( 'PROTEC_CRM_FORM_IDS' ) ) {
		$allowed = array_map( 'intval', explode( ',', PROTEC_CRM_FORM_IDS ) );
		if ( ! in_array( (int) $form['id'], $allowed, true ) ) {
			return;
		}
	}
	if ( isset( $entry['status'] ) && 'spam' === $entry['status'] ) {
		return;
	}

	// Build { "Field label": "value" } so the CRM can recognise name, phone, email, etc.
	$fields = array();
	foreach ( $form['fields'] as $field ) {
		if ( in_array( $field->type, array( 'html', 'section', 'page', 'captcha', 'honeypot' ), true ) ) {
			continue;
		}
		$label = $field->adminLabel ? $field->adminLabel : $field->label;
		if ( is_array( $field->inputs ) && $field->inputs ) {
			foreach ( $field->inputs as $input ) {
				$value = rgar( $entry, (string) $input['id'] );
				if ( '' !== $value && null !== $value ) {
					$fields[ $label . ' (' . $input['label'] . ')' ] = $value;
				}
			}
		} else {
			$value = $field->get_value_export( $entry );
			if ( '' !== $value && null !== $value ) {
				$fields[ $label ] = $value;
			}
		}
	}
	$fields['form'] = $form['title'];
	$fields['page'] = rgar( $entry, 'source_url' );

	wp_remote_post(
		PROTEC_CRM_INTAKE_URL,
		array(
			'timeout'  => 8,
			'blocking' => false,
			'headers'  => array(
				'Content-Type'  => 'application/json',
				'X-Intake-Key'  => PROTEC_CRM_INTAKE_KEY,
			),
			'body'     => wp_json_encode( $fields ),
		)
	);
}
