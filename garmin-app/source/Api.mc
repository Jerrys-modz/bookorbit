import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.Media;
import Toybox.WatchUi;

//! Requests to the server's /api/v1/garmin routes.
module Api {

    typedef JsonCallback as Method(code as Number, data as Dictionary or String or Null) as Void;
    typedef AudioCallback as Method(code as Number, data as Media.ContentRef or Null) as Void;

    function isConfigured() as Boolean {
        var url = setting("serverUrl");
        return url.find("https://") == 0 && url.length() > 8 && setting("apiKey").length() > 0;
    }

    function getJson(path as String, params as Dictionary or Null, callback as Method) as Void {
        Communications.makeWebRequest(endpoint(path), params as Dictionary<Object, Object>, {
            :method => Communications.HTTP_REQUEST_METHOD_GET,
            :headers => headers(),
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, callback as JsonCallback);
    }

    function postJson(path as String, body as Dictionary, callback as Method) as Void {
        var withType = headers();
        withType["Content-Type"] = Communications.REQUEST_CONTENT_TYPE_JSON;
        Communications.makeWebRequest(endpoint(path), body as Dictionary<Object, Object>, {
            :method => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => withType,
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, callback as JsonCallback);
    }

    function getAudio(path as String, params as Dictionary, callback as Method) as Void {
        Communications.makeWebRequest(endpoint(path), params as Dictionary<Object, Object>, {
            :method => Communications.HTTP_REQUEST_METHOD_GET,
            :headers => headers(),
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_AUDIO,
            :mediaEncoding => Media.ENCODING_MP3
        }, callback as JsonCallback);
    }

    function errorText(code as Number) as String {
        var id = null;
        if (code == Communications.STORAGE_FULL) {
            id = Rez.Strings.ErrorStorageFull;
        } else if (code == Communications.SECURE_CONNECTION_REQUIRED) {
            id = Rez.Strings.ErrorHttps;
        } else if (code == Communications.NETWORK_REQUEST_TIMED_OUT) {
            id = Rez.Strings.ErrorTimeout;
        } else if (code == Communications.BLE_CONNECTION_UNAVAILABLE || code == 0) {
            id = Rez.Strings.ErrorNoConnection;
        } else if (code == 401) {
            id = Rez.Strings.ErrorKey;
        } else if (code == 403) {
            id = Rez.Strings.ErrorPermission;
        } else if (code == 404) {
            id = Rez.Strings.ErrorNotFound;
        } else if (code == 422) {
            id = Rez.Strings.ErrorLength;
        }
        if (id != null) {
            return WatchUi.loadResource(id) as String;
        }
        return (WatchUi.loadResource(Rez.Strings.ErrorServer) as String) + " " + code;
    }

    function setting(key as String) as String {
        var value = Properties.getValue(key);
        return value instanceof String ? value : "";
    }

    function endpoint(path as String) as String {
        var base = setting("serverUrl");
        while (base.length() > 0 && base.substring(base.length() - 1, base.length()).equals("/")) {
            base = base.substring(0, base.length() - 1) as String;
        }
        return base + "/api/v1/garmin/books" + path;
    }

    function headers() as Dictionary {
        return { "Authorization" => "Bearer " + setting("apiKey") };
    }
}
