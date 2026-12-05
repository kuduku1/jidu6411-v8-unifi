'use strict';
'require view';
'require rpc';
'require ui';

var callGetStatus = rpc.declare({ object: 'odu', method: 'getStatus' });
var callGetControl = rpc.declare({ object: 'odu', method: 'getControl' });
var callSetMode = rpc.declare({ object: 'odu', method: 'setMode', params: [ 'mode' ] });
var callDelSms = rpc.declare({ object: 'odu', method: 'delSms', params: [ 'idx' ] });
var callRebootOdu = rpc.declare({ object: 'odu', method: 'rebootOdu' });

function parseSms(raw) {
	if (!raw) return [];
	var msgs = [], lines = raw.split(/\r?\n/), cur = null;
	for (var i = 0; i < lines.length; i++) {
		var l = lines[i];
		var m = l.match(/^\+CMGL:\s*(\d+),\"([^\"]*)\",\"([^\"]*)\",[^,]*,\"([^\"]*)\"/);
		if (m) {
			if (cur) msgs.push(cur);
			cur = { idx: m[1], stat: m[2], sender: m[3], time: m[4], body: '' };
		} else if (cur && l !== 'OK' && l !== 'ERROR') {
			cur.body += (cur.body ? '\n' : '') + l;
		}
	}
	if (cur) msgs.push(cur);
	return msgs;
}

return view.extend({
	load: function() {
		return Promise.all([
			callGetStatus().catch(function() { return { error: 'ODU unreachable' }; }),
			callGetControl().catch(function() { return { raw_sms: '' }; })
		]);
	},
	render: function(res) {
		var d = (res && res[0]) || {};
		var c = (res && res[1]) || {};

		var uptimeStr = d.uptime ? ('%t'.format(parseInt(d.uptime, 10) || 0)) : '-';
		var infoFields = [
			_('ODU Model / Firmware'), (d.model || '-') + ' (' + (d.sw_ver || '-') + ')',
			_('IMEI / SIM Status'), (c.imei || '-') + ' | ' + (c.sim_status || '-'),
			_('Uptime / Status'), uptimeStr + ' | ' + (d.data_status || '-'),
			_('Operator / Mode'), (d.operator || '-') + ' | ' + (d.network_mode || '-'),
			_('Band / Bandwidth'), (d.band || '-') + ' / ' + (d.bandwidth || '-'),
			_('Signal (RSSI / RSRP / SINR / RSRQ)'), (d.rssi || '-') + ' dBm / ' + (d.sinr || '-') + ' dB / ' + (d.rsrq || '-') + ' dB',
			_('PCI / EARFCN / Cell ID'), (d.pci || '-') + ' / ' + (d.earfcn || '-') + ' / ' + (d.ecgi || '-'),
			_('PLMN / CQI / BeamID'), (d.nr5g_cellloc || '-') + ' | Beam ' + (d.beam || '-'),
			_('MIMO / Peak Throughput'), (d.mimo || '-') + ' | Peak: ' + (d.tpt_max || '-'),
			_('ODU Web UI'), E('a', { href: 'https://192.168.225.1/pages.html', target: '_blank', rel: 'noopener' }, 'https://192.168.225.1/pages.html')
		];
		var infoTable = E('table', { 'class': 'table' });
		for (var i = 0; i < infoFields.length; i += 2) {
			infoTable.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left', 'width': '33%' }, [ infoFields[i] ]),
				E('td', { 'class': 'td left' }, [ infoFields[i + 1] ])
			]));
		}

		var modeSelect = E('select', { 'class': 'cbi-input-select', id: 'odu-mode' }, [
			E('option', { value: 'Auto', selected: c.mode_pref === 'Auto' ? 'selected' : null }, _('5G SA + NSA Auto')),
			E('option', { value: 'SA', selected: c.mode_pref === 'SA' ? 'selected' : null }, _('5G SA Only')),
			E('option', { value: 'NSA', selected: c.mode_pref === 'NSA' ? 'selected' : null }, _('5G NSA Only'))
		]);
		var ctrlBox = E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, _('Jio ODU Controls')),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Network Mode')),
				E('div', { 'class': 'cbi-value-field' }, [
					modeSelect, ' ',
					E('button', {
						'class': 'btn cbi-button cbi-button-apply',
						click: ui.createHandlerFn(this, function() {
							return callSetMode(modeSelect.value).then(function() {
								ui.addNotification(null, E('p', _('ODU network mode updated.')), 'info');
							});
						})
					}, _('Apply Mode')), ' ',
					E('button', {
						'class': 'btn cbi-button cbi-button-negative',
						click: ui.createHandlerFn(this, function() {
							if (!confirm(_('Reboot Jio ODU (192.168.225.1) now?'))) return;
							return callRebootOdu().then(function() {
								ui.addNotification(null, E('p', _('ODU rebooting... wait ~30s.')), 'info');
							});
						})
					}, _('Reboot ODU'))
				])
			])
		]);

		var msgs = parseSms(c.raw_sms);
		var smsTable = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('From')),
				E('th', { 'class': 'th' }, _('Time')),
				E('th', { 'class': 'th' }, _('Message')),
				E('th', { 'class': 'th' }, _('Action'))
			])
		]);
		if (msgs.length === 0) {
			smsTable.appendChild(E('tr', { 'class': 'tr placeholder' }, [
				E('td', { 'class': 'td', colspan: 4 }, _('No SMS messages on ODU.'))
			]));
		} else {
			msgs.forEach(function(m) {
				smsTable.appendChild(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td' }, m.sender),
					E('td', { 'class': 'td' }, m.time),
					E('td', { 'class': 'td' }, m.body),
					E('td', { 'class': 'td' }, [
						E('button', {
							'class': 'btn cbi-button cbi-button-remove',
							click: ui.createHandlerFn(this, function() { return callDelSms(m.idx).then(function() { location.reload(); }); })
						}, _('Delete'))
					])
				]));
			});
		}

		var nbrTable = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('NR-ARFCN')),
				E('th', { 'class': 'th' }, _('PCI')),
				E('th', { 'class': 'th' }, _('SS-RSRP (dBm)')),
				E('th', { 'class': 'th' }, _('SS-RSRQ (dB)'))
			])
		]);
		var nbrs = d.neighbors ? d.neighbors.split(',') : [];
		if (nbrs.length === 0) {
			nbrTable.appendChild(E('tr', { 'class': 'tr placeholder' }, [
				E('td', { 'class': 'td', colspan: 4 }, _('No neighbor cells reported yet.'))
			]));
		} else {
			nbrs.forEach(function(item) {
				var p = item.split(':');
				nbrTable.appendChild(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td' }, p[0] || '-'),
					E('td', { 'class': 'td' }, p[1] || '-'),
					E('td', { 'class': 'td' }, p[2] || '-'),
					E('td', { 'class': 'td' }, p[3] || '-')
				]));
			});
		}

		return E('div', {}, [
			E('h2', {}, [ _('Jio ODU Live 5G Panel & Controls'), ' ', E('button', { 'class': 'btn cbi-button', click: function() { location.reload(); } }, _('Refresh')) ]),
			E('div', { 'class': 'cbi-section' }, [ E('h3', {}, _('Serving Cell, IMEI & Radio Metrics')), infoTable ]),
			ctrlBox,
			E('div', { 'class': 'cbi-section' }, [ E('h3', {}, _('ODU SMS Inbox')), smsTable ]),
			E('div', { 'class': 'cbi-section' }, [ E('h3', {}, _('5G NR Neighbor Cells (Scan History)')), nbrTable ])
		]);
	},
	handleSaveApply: null, handleSave: null, handleReset: null
});
