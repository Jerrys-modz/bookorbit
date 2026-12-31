import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.Media;
import Toybox.Time;
import Toybox.WatchUi;

//! Sends positions, then downloads missing parts, one request at a time. Every finished part is
//! recorded at once, so an interrupted sync carries on from there.
class BookSyncDelegate extends Communications.SyncDelegate {

    private const MAX_RETRIES = 2;
    //! How often an automatic sync may run only to look for progress made on other devices.
    private const CHECK_SECONDS = 300;

    private var mIds as Array<Number> = [] as Array<Number>;
    private var mIndex as Number = 0;
    private var mBook as Store.Book or Null = null;
    private var mRetries as Number = 0;
    private var mError as String or Null = null;
    private var mRunning as Boolean = false;

    function initialize() {
        SyncDelegate.initialize();
    }

    function isSyncNeeded() as Boolean {
        if (Storage.getValue(Store.FORCE_KEY) == true) {
            return true;
        }
        var synced = Storage.getValue(Store.SYNCED_KEY) as Number or Null;
        var checkDue = synced == null || Time.now().value() - synced >= CHECK_SECONDS;
        var ids = Store.ids();
        for (var i = 0; i < ids.size(); i++) {
            var book = Store.find(ids[i]);
            if (book != null && (Store.needsSync(book) || (checkDue && book[Store.FAILED] != true))) {
                return true;
            }
        }
        return false;
    }

    function onStartSync() as Void {
        mRunning = true;
        Storage.deleteValue(Store.FORCE_KEY);
        Storage.setValue(Store.SYNCED_KEY, Time.now().value());
        removeUnselected();
        mIds = Store.ids();
        mIndex = 0;
        mError = null;
        if (mIds.size() > 0 && !Api.isConfigured()) {
            finish(WatchUi.loadResource(Rez.Strings.SetupNeeded) as String);
            return;
        }
        startBook();
    }

    function onStopSync() as Void {
        mRunning = false;
        Communications.cancelAllRequests();
        Communications.notifySyncComplete(null);
    }

    private function removeUnselected() as Void {
        var ids = Store.ids();
        for (var i = 0; i < ids.size(); i++) {
            var book = Store.find(ids[i]);
            if (book != null && book[Store.REMOVED] == true) {
                Store.forget(book);
            }
        }
    }

    private function startBook() as Void {
        if (mIndex >= mIds.size()) {
            finish(mError);
            return;
        }
        mRetries = 0;
        var book = Store.find(mIds[mIndex]);
        if (book == null) {
            nextBook();
            return;
        }
        mBook = book;
        if (book[Store.UNSENT] == true) {
            Api.postJson("/" + book[Store.ID] + "/position", {
                "positionSeconds" => book[Store.POSITION],
                "capturedAt" => book[Store.CAPTURED]
            }, method(:onPositionSent));
        } else {
            fetchBook();
        }
    }

    private function nextBook() as Void {
        mIndex++;
        startBook();
    }

    function onPositionSent(code as Number, data as Dictionary or String or Null) as Void {
        var book = mBook;
        if (!mRunning || book == null) {
            return;
        }
        if (code <= 0) {
            finish(Api.errorText(code));
            return;
        }
        if (code == 200) {
            book[Store.UNSENT] = false;
            Store.save(book);
        } else {
            mError = Api.errorText(code);
        }
        fetchBook();
    }

    private function fetchBook() as Void {
        Api.getJson("/" + (mBook as Store.Book)[Store.ID], null, method(:onBook));
    }

    function onBook(code as Number, data as Dictionary or String or Null) as Void {
        var book = mBook;
        if (!mRunning || book == null) {
            return;
        }
        if (code != 200 || !(data instanceof Dictionary)) {
            skipOrStop(code);
            return;
        }
        if (book[Store.LAYOUT] == null || !(data["layout"] as String).equals(book[Store.LAYOUT])) {
            Store.clearParts(book);
        }
        var copied = [Store.TITLE, Store.AUTHOR, Store.LAYOUT, Store.PART_SECONDS, Store.PART_COUNT, Store.DURATION] as Array<String>;
        for (var i = 0; i < copied.size(); i++) {
            book[copied[i]] = data[copied[i]];
        }
        if ((data["capturedAt"] as Number) > (book[Store.CAPTURED] as Number)) {
            book[Store.POSITION] = data["positionSeconds"];
            book[Store.CAPTURED] = data["capturedAt"];
        }
        book[Store.FAILED] = false;
        Store.save(book);
        fetchPart();
    }

    private function fetchPart() as Void {
        var book = mBook as Store.Book;
        var saved = book[Store.SAVED] as Number;
        var count = book[Store.PART_COUNT] as Number;
        reportProgress(saved, count);
        if (saved >= count) {
            nextBook();
            return;
        }
        Api.getAudio("/" + book[Store.ID] + "/parts/" + saved, { "layout" => book[Store.LAYOUT] }, method(:onPart));
    }

    function onPart(code as Number, data as Media.ContentRef or Null) as Void {
        var book = mBook;
        if (!mRunning || book == null) {
            if (data instanceof Media.ContentRef) {
                Store.deleteAudio(data.getId());
            }
            return;
        }
        if (code == 200 && data instanceof Media.ContentRef) {
            mRetries = 0;
            Store.addPart(book, data.getId());
            fetchPart();
            return;
        }
        var worthRetrying = code != Communications.STORAGE_FULL && (code <= 0 || code == 200 || code == 409 || code >= 500);
        if (worthRetrying && mRetries < MAX_RETRIES) {
            mRetries++;
            if (code == 409) {
                fetchBook();
            } else {
                fetchPart();
            }
            return;
        }
        skipOrStop(code);
    }

    //! A refusal concerns this book only. Without a connection or space, the rest would fail too.
    private function skipOrStop(code as Number) as Void {
        if (code <= 0 || code == 401) {
            finish(Api.errorText(code));
            return;
        }
        var book = mBook as Store.Book;
        book[Store.FAILED] = true;
        Store.save(book);
        mError = Api.errorText(code);
        nextBook();
    }

    private function reportProgress(saved as Number, count as Number) as Void {
        var fraction = count > 0 ? saved.toFloat() / count : 1.0;
        Communications.notifySyncProgress((100 * (mIndex + fraction) / mIds.size()).toNumber());
    }

    private function finish(error as String or Null) as Void {
        mRunning = false;
        Communications.notifySyncComplete(error);
    }
}
