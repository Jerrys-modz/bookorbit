import Toybox.Application;
import Toybox.Lang;
import Toybox.Media;

//! Hands one book to the system player and records how far it got.
class BookContentDelegate extends Media.ContentDelegate {

    private var mBook as Store.Book or Null;
    private var mParts as Array = [];
    private var mIterator as BookContentIterator;
    //! Where the listener really was. Resuming replays the part from its start, and pausing before
    //! catching up must not move the saved position back.
    private var mReplayUntil as Number or Null = null;
    private var mReplayPart as Number = 0;

    function initialize(bookId as Number or Null) {
        ContentDelegate.initialize();
        mBook = chooseBook(bookId);
        var part = 0;
        var offset = 0;
        var book = mBook;
        if (book != null) {
            Storage.setValue(Store.LAST_KEY, book[Store.ID] as Number);
            mParts = Store.parts(book);
            var position = book[Store.POSITION] as Number;
            var partSeconds = book[Store.PART_SECONDS] as Number;
            var finished = position + 10 >= (book[Store.DURATION] as Number);
            if (!finished && position > 0) {
                part = position / partSeconds;
                offset = position % partSeconds;
                if (part >= mParts.size()) {
                    part = mParts.size() - 1;
                    offset = 0;
                }
                mReplayUntil = position;
                mReplayPart = part;
            }
        }
        if (Properties.getValue("exactResume") != true) {
            offset = 0;
        }
        mIterator = new BookContentIterator(mBook, mParts, part, offset);
    }

    function getContentIterator() as ContentIterator or Null {
        return mIterator;
    }

    function resetContentIterator() as ContentIterator or Null {
        mReplayUntil = null;
        mIterator = new BookContentIterator(mBook, mParts, 0, 0);
        return mIterator;
    }

    function onSong(refId as Object, event as SongEvent, playbackPosition as Number or PlaybackPosition) as Void {
        var book = mBook;
        var part = mParts.indexOf(refId);
        if (book == null || part < 0) {
            return;
        }
        var partSeconds = book[Store.PART_SECONDS] as Number;
        var position = part * partSeconds;
        if (event == Media.SONG_EVENT_COMPLETE) {
            position += partSeconds;
        } else if (event == Media.SONG_EVENT_PAUSE || event == Media.SONG_EVENT_STOP || event == Media.SONG_EVENT_PLAYBACK_NOTIFY) {
            position += playbackPosition as Number;
        } else {
            return;
        }
        var duration = book[Store.DURATION] as Number;
        if (position > duration) {
            position = duration;
        }
        var replayUntil = mReplayUntil;
        if (replayUntil != null) {
            if (part == mReplayPart && position < replayUntil) {
                return;
            }
            mReplayUntil = null;
        }
        Store.setPosition(book, position);
    }

    private function chooseBook(bookId as Number or Null) as Store.Book or Null {
        var candidates = [bookId, Storage.getValue(Store.LAST_KEY)] as Array;
        candidates.addAll(Store.ids());
        for (var i = 0; i < candidates.size(); i++) {
            var id = candidates[i];
            var book = id == null ? null : Store.find(id as Number);
            if (book != null && (book[Store.SAVED] as Number) > 0) {
                return book;
            }
        }
        return null;
    }
}
