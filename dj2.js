/**
 * Are we there yet?
 */
var Awty = (function Awty () {
    var _debug = 0, _key, __interval, __timr, _defaultAction, __actions = {}, _server = 'https://hwm.meetingroom365.com';

    function rint (max) {
        return Math.floor(Math.random() * Math.floor(max));
    }

    function setKey (k) {
        _key = k;
    }

    function addAction (key, fn) {
        __actions[key] = fn;
    }

    function debugState () {
        console.log({  __interval: __interval, _server: _server, _debug: _debug, _key: _key });
    }

    function sendCommand (k, cmd, v) {
        var url = _server + '/cmd/' + k + '/' + encodeURIComponent(cmd) + '?_=' + rint(999999999);
        if (v) url += '&v=' + encodeURIComponent(v);
        $.get(url);
    }

    // hwm sends each command to the open socket and also queues it for /s/, so one command can arrive both ways.
    // Each arrival cancels a matching one from the other path seen in the last 2 minutes (t6054).
    var _seen = { ws: [], poll: [] };

    function _isNew (command, from) {
        var now = + new Date(), other = from == 'ws' ? 'poll' : 'ws', i;
        for (var k in _seen) _seen[k] = _seen[k].filter(function (e) { return now - e.ts < 120000; });
        for (i = 0; i < _seen[other].length; i++) {
            if (_seen[other][i].c === command) { _seen[other].splice(i, 1); return false; }
        }
        _seen[from].push({ c: command, ts: now });
        return true;
    }

    function _runCommands (data, from) {
        var cmds = data ? String(data).split(',') : [];

        cmds.forEach(function (command) {
            var ts = + new Date(), v = null;

            if (command === '0' || command === 'hb' || command === '') return;
            if (!_isNew(command, from)) return;

            command = decodeURIComponent(command);

            if (command.indexOf('||') !== -1) {
                var parts = command.split('||');
                command = parts[0];
                v = parts[1];
            }

            if (__actions[command] && typeof __actions[command] == 'function') __actions[command](ts, v);
        });
    }

    function _wsLive () {
        return window.__ws && window.__ws.readyState === 1;
    }

    // One socket per page: open only when there is none or it has closed. hwm pings at protocol level,
    // which the page never sees, so an open socket is what counts as live. Only a socket that never opened
    // counts as an error; after 10 of those the page stops trying (t6054).
    function _openSocket () {
        if (window.__ws && (window.__ws.readyState === 0 || window.__ws.readyState === 1)) return;
        if (window.__wsErrorCount && window.__wsErrorCount >= 10) return;

        var u = _server.replace('http', 'ws') + '/ws/' + _key, opened = false, ws;
        try { ws = new WebSocket(u); } catch (e) { window.__wsErrorCount = (window.__wsErrorCount || 0) + 1; return; }
        window.__ws = ws;

        ws.onopen = function () {
            if (_debug) console.log('ws opened', arguments);
            opened = true;
            window.__wsErrorCount = 0;
            window.__lastPingTs = + new Date();
        };

        ws.onclose = function () {
            if (!opened) window.__wsErrorCount = (window.__wsErrorCount || 0) + 1;
            if (_debug) console.log('ws closed');
            if (window.__ws === ws) window.__lastPingTs = 0;
        };

        ws.onmessage = function (cmd) {
            if (_debug) console.log('ws cmd', cmd.data);

            window.__lastPingTs = + new Date();
            if (cmd.data == 'hb') return;

            _runCommands(cmd.data, 'ws');

            // Default action
            if (_defaultAction && typeof _defaultAction == 'function') _defaultAction(cmd);
        };
    }

    function _poll (newConf) {
        if (typeof newConf == 'string') _key = newConf;
        if (!newConf || typeof newConf != 'object') newConf = {};
        if (newConf.defaultAction) _defaultAction = newConf.defaultAction;
        if (newConf.server) _server = newConf.server;
        if (newConf.debug) _debug = newConf.debug;
        if (newConf.key) _key = newConf.key;
        var _st = new Date().getTime();

        if (!_key) return console.warn('Cannot init without assigning a key.');
        if (!jQuery || !$) return console.warn('Requires jQuery.');

        _openSocket();
        if (_wsLive()) window.__lastPingTs = + new Date();

        // /s/ keeps polling while the socket is open: it is what clears the queue, and it covers a socket
        // that died without the page noticing.
        $.get(_server + '/s/' + _key + '?_=' + rint(999999999), function (cmd) {
            var ms = new Date().getTime() - _st;

            _runCommands(cmd, 'poll');

            // Adjust interval for next request
            __interval = Math.max(Math.min(ms * 12, 30000), 4800);

            // Default action and debugging
            if (_defaultAction && typeof _defaultAction == 'function') _defaultAction(cmd);
            if (_debug) console.log(ms, 'ms', '-', cmd, '-', __interval);

            // Make next request
            clearTimeout(__timr);
            __timr = setTimeout(_poll, __interval);
        }).fail(function () {
            clearTimeout(__timr);
            __timr = setTimeout(_poll, 7500);
        });
    }

    if (_key) _poll();

    return function () {
        return {
            sendCommand: sendCommand,
            debugState: debugState,
            addAction: addAction,
            setKey: setKey,
            init: _poll
        };
    };
})();


/**
 * DisplayJoy Client Library
 * @constructor
 * @example
 * var dj = new DisplayJoy();
 */
var DisplayJoy = (function DisplayJoy () {
    var getConfTimer, awty, _srvr = 'https://hwm.meetingroom365.com', _APIURL = 'https://api.meetingroom365.com';

    if (window._APIURL) _APIURL = window._APIURL;

    function setLocalStorage (key, value) {
        if (!key || !value) return false;

        try { localStorage.setItem(key, value) } catch (e) {
            if (window._debug) console.log(e);
            return false;
        }

        return true;
    }

    function getLocalStorage (key) {
        var result = '';

        try { result = localStorage.getItem(key) } catch (e) {
            if (window._debug) console.log(e);
            return result;
        }

        return result;
    }

    function getJSON (url, cb) {
        var xmlHttp = new XMLHttpRequest();

        xmlHttp.onreadystatechange = function () {
            if (xmlHttp.readyState == 4 && xmlHttp.status == 200)
                cb(xmlHttp.response);
        };

        xmlHttp.open("GET", url, true);
        xmlHttp.responseType = 'json';
        xmlHttp.send(null);
    }

    var _secret = '';

    function setSecret (s) { _secret = s || ''; }

    function _getSearchParam (k) {
        var val;
        try {
            if (location.search.indexOf(k) !== -1) val = location.search.split(k + '=')[1];
            if (val && val.indexOf('&') !== -1) val = val.split('&')[0];
        } catch (e) {}
        return val || '';
    }

    function returnBestSecret (displayKey) {
        if (_secret) return _secret;
        var s = _getSearchParam('secret');
        if (s) return s;
        try {
            if (displayKey) {
                var v = localStorage.getItem('__secret_' + displayKey);
                if (v) return v;
            }
            var g = localStorage.getItem('__secret');
            if (g) return g;
        } catch (e) {}
        return '';
    }

    function gConfUrl (key) {
        var url = _APIURL + '/api/display/config/' + key + '?ts=' + Date.now();
        var secret = returnBestSecret(key);
        if (secret) url += '&secret=' + encodeURIComponent(secret);
        return url;
    }

    function setConfig (config) {
        window.__deviceConfiguration = config;
    }

    function handleUpdate (msg) {
        if (window.getConfiguration) window.getConfiguration();
        else getConfiguration();
        if (window._debug) console.log('getConfiguration', msg);
    }

    function handleRestart () {
        if (window.restartApp && typeof window.restartApp === 'function')
            window.restartApp();
    }

    function getConfiguration (cb) {

        clearTimeout(getConfTimer); // Debounce

        getConfTimer = setTimeout(function () {

            if (window.getConfig && typeof window.getConfig === "function")
                window.getConfig();

            else {
                if (!window.__displayKey) return;

                var displayKey = window.__displayKey;
                displayKey = displayKey.replace('mgr-', '');

                getJSON(gConfUrl(displayKey), function (data) {
                    if (data && typeof data === 'object') {
                        if (window.applyConfiguration) window.applyConfiguration(data);
                        else window.displayConfig = data;
                        if (window._debug) console.log('Device configuration:', data);
                    }
                });
            }
        }, 900);

        if (cb && typeof cb === "function") cb();
    }

    function calculateAnalytics () {
        var MR365EPOCH = 1454212801000;
        var truncatedTimestamp = Math.floor(((+ new Date) - MR365EPOCH) / (5 * 60 * 1000));

        if (!window.__uptime) window.__uptime = getLocalStorage('__uptime');
        if (window.__uptime && typeof window.__uptime === 'string') window.__uptime = window.__uptime.split(',');
        if (!window.__uptime) window.__uptime = [];

        if (window.__uptime.indexOf(truncatedTimestamp) === -1) {
            window.__uptime.push(truncatedTimestamp);

            var uptimeString = window.__uptime.join(',').replace(/"/g,"");
            setLocalStorage('__uptime', uptimeString);
        }
    }

    function updateStatus (obj, cb) {
        if (!window.__displayKey) return;

        try { obj = JSON.parse(obj) } catch (e) {}
        if (!obj || typeof obj !== 'object') obj = {};

        if (!obj.displayKey) obj.displayKey = window.__displayKey;
        if (!obj.key) obj.key = window.__displayKey;
        obj.site = location.hostname;

        if (__uptime && Array.isArray(__uptime)) {
            var uptimeString = __uptime.join(',').replace(/"/g,"");

            if (!window.__lastUptimeString || window.__lastUptimeString != uptimeString) {
                obj.uptime = uptimeString;
                window.__lastUptimeString = uptimeString;
            }
        }

        try { obj.meetings = JSON.parse(obj.meetings) } catch (e) {}

        if (obj.meetings && typeof obj.meetings == 'object' && !Object.keys(obj.meetings).length) delete obj.meetings;

        // Attempt to remove invalid characters which may cause a bug
        try { obj = JSON.parse(obj.toString().trim()) } catch (e) {} // silent

        // POST updated state
        if (!window.$ || !_APIURL) return;
        $.post(_APIURL + '/displaystate', obj, function () {
            // Todo: Received
        });

        if (cb && typeof cb === "function") cb();
    }

    function addAction (key, fn) {
        if (!awty) return console.warn('Uninstantiated instance of DisplayJoy cannot listen for events.');
        awty.addAction(key, fn);
    }

    function initialize (cb) {
        if (window._djServerUrl) _srvr = window._djServerUrl;

        // Do not proceed if we've already initialized
        if (awty && cb && typeof cb === "function") return cb();

        awty = new Awty();
        addAction('restart', handleRestart); // Todo: move out
        addAction('update', handleUpdate); // Todo: move out

        if (!window.restartApp) window.restartApp = function () {
            if (performance.now() < 60000) return;
            if (window._debug) console.log('Restarting..');
            try { top.location.reload() } catch(e){}
            try { parent.location.reload() } catch(e){}
            try { location.reload() } catch(e){}
        };

        // Initialize uptime analytics
        clearInterval(window._calculateAnalyticsTimer);
        window._calculateAnalyticsTimer = setInterval(calculateAnalytics, 60 * 1000);
        calculateAnalytics();

        if (cb && typeof cb === "function") cb();
    }

    function init (key, cb) {
        window.__displayKey = key;
        // setLocalStorage('_displayKey', key);

        initialize(function () {
            awty.init({ key: key, server: _srvr }, cb);
        });
    }


    /**
     * Create / export globals
     */
    var __DisplayJoy = {};

    __DisplayJoy.getConfiguration = getConfiguration;
    __DisplayJoy.updateStatus = updateStatus;
    __DisplayJoy.initialize = initialize;
    __DisplayJoy.setConfig = setConfig;
    __DisplayJoy.setSecret = setSecret;
    __DisplayJoy.on = addAction;
    __DisplayJoy.init = init;

    return function () {
        return __DisplayJoy;
    };

})();
