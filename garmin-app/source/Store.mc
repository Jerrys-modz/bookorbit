import Toybox.Application;
import Toybox.Lang;
import Toybox.Media;
import Toybox.Time;

//! What the watch keeps about each chosen book. Audio lives in the system media cache; this holds
//! the ids that find it again.
module Store {

    typedef Book as Dictionary<String, Object or Null>;

    const ID = "id";
    const TITLE = "title";
    const AUTHOR = "author";
    //! Fingerprint of the audio the parts were cut from, null until the first sync.
    const LAYOUT = "layout";
    const PART_SECONDS = "partSeconds";
    const PART_COUNT = "partCount";
    const DURATION = "durationSeconds";
    //! How many parts are on the watch. They always arrive in order.
    const SAVED = "saved";
    const POSITION = "positionSeconds";
    const CAPTURED = "capturedAt";
    //! The position has not reached the server yet.
    const UNSENT = "unsent";
    //! Unticked by the user; the audio goes at the next sync.
    const REMOVED = "removed";
    //! The server refused this book, so automatic syncs leave it alone.
    const FAILED = "failed";

    const IDS_KEY = "ids";
    const LAST_KEY = "last";
    const FORCE_KEY = "force";
    const SYNCED_KEY = "synced";

    //! A stored value is limited to 32 KB, which the part ids of a long book could pass.
    const PARTS_PER_KEY = 100;

    function ids() as Array<Number> {
        var ids = Storage.getValue(IDS_KEY);
        return ids == null ? [] as Array<Number> : ids as Array<Number>;
    }

    function find(id as Number) as Book or Null {
        return Storage.getValue("b" + id) as Book or Null;
    }

    function save(book as Book) as Void {
        Storage.setValue("b" + book[ID], book as Dictionary<PropertyKeyType, PropertyValueType>);
    }

    function isSelected(id as Number) as Boolean {
        var book = find(id);
        return book != null && book[REMOVED] != true;
    }

    function select(id as Number, title as String, author as String) as Void {
        var book = find(id);
        if (book == null) {
            book = {
                ID => id, TITLE => title, AUTHOR => author, LAYOUT => null, PART_SECONDS => 0, PART_COUNT => 0,
                DURATION => 0, SAVED => 0, POSITION => 0, CAPTURED => 0
            } as Book;
            var all = ids();
            all.add(id);
            Storage.setValue(IDS_KEY, all as Array<PropertyValueType>);
        }
        book[REMOVED] = false;
        book[FAILED] = false;
        save(book);
    }

    function unselect(id as Number) as Void {
        var book = find(id);
        if (book != null) {
            book[REMOVED] = true;
            save(book);
        }
    }

    function forget(book as Book) as Void {
        clearParts(book);
        Storage.deleteValue("b" + book[ID]);
        var all = ids();
        all.remove(book[ID] as Number);
        Storage.setValue(IDS_KEY, all as Array<PropertyValueType>);
    }

    //! Starts from the stored book, as a sync may have changed it since playback began.
    function setPosition(playing as Book, seconds as Number) as Void {
        var book = find(playing[ID] as Number);
        if (book == null || book[LAYOUT] == null || !(book[LAYOUT] as String).equals(playing[LAYOUT])) {
            return;
        }
        book[POSITION] = seconds;
        book[CAPTURED] = Time.now().value();
        book[UNSENT] = true;
        save(book);
    }

    function parts(book as Book) as Array {
        var all = [];
        var saved = book[SAVED] as Number;
        for (var chunk = 0; chunk * PARTS_PER_KEY < saved; chunk++) {
            var stored = Storage.getValue(partsKey(book, chunk));
            if (stored != null) {
                all.addAll(stored as Array);
            }
        }
        return all;
    }

    function addPart(book as Book, refId as Object) as Void {
        var saved = book[SAVED] as Number;
        var key = partsKey(book, saved / PARTS_PER_KEY);
        var inChunk = saved % PARTS_PER_KEY;
        var stored = inChunk == 0 ? null : Storage.getValue(key);
        var chunk = stored == null ? [] : stored as Array;
        chunk.add(refId);
        Storage.setValue(key, chunk as Array<PropertyValueType>);
        book[SAVED] = saved + 1;
        save(book);
    }

    function clearParts(book as Book) as Void {
        var all = parts(book);
        for (var i = 0; i < all.size(); i++) {
            deleteAudio(all[i]);
        }
        var saved = book[SAVED] as Number;
        for (var chunk = 0; chunk * PARTS_PER_KEY < saved; chunk++) {
            Storage.deleteValue(partsKey(book, chunk));
        }
        book[SAVED] = 0;
        save(book);
    }

    function deleteAudio(refId as Object) as Void {
        try {
            Media.deleteCachedItem(new Media.ContentRef(refId, Media.CONTENT_TYPE_AUDIO));
        } catch (e) {
            // The system may have dropped the file already, which is what was asked for.
        }
    }

    function needsSync(book as Book) as Boolean {
        if (book[REMOVED] == true) {
            return true;
        }
        if (book[FAILED] == true) {
            return false;
        }
        return book[UNSENT] == true || book[LAYOUT] == null || (book[SAVED] as Number) < (book[PART_COUNT] as Number);
    }

    function partsKey(book as Book, chunk as Number) as String {
        return "p" + book[ID] + "_" + chunk;
    }
}
