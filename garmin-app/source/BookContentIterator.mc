import Toybox.Lang;
import Toybox.Media;

//! Walks the parts of one book in order.
class BookContentIterator extends Media.ContentIterator {

    private var mBook as Store.Book or Null;
    private var mParts as Array;
    private var mIndex as Number;
    //! Seconds into the first part to start at, used up once the player leaves that part.
    private var mStartOffset as Number;

    function initialize(book as Store.Book or Null, parts as Array, index as Number, startOffset as Number) {
        ContentIterator.initialize();
        mBook = book;
        mParts = parts;
        mIndex = index;
        mStartOffset = startOffset;
    }

    function get() as Content or Null {
        return contentAt(mIndex);
    }

    function next() as Content or Null {
        return moveTo(mIndex + 1);
    }

    function previous() as Content or Null {
        return moveTo(mIndex - 1);
    }

    function peekNext() as Content or Null {
        return contentAt(mIndex + 1);
    }

    function peekPrevious() as Content or Null {
        return contentAt(mIndex - 1);
    }

    function canSkip() as Boolean {
        return true;
    }

    function shuffling() as Boolean {
        return false;
    }

    function getPlaybackProfile() as PlaybackProfile or Null {
        var profile = new Media.PlaybackProfile();
        profile.playbackControls = [
            Media.PLAYBACK_CONTROL_PLAYBACK,
            Media.PLAYBACK_CONTROL_SKIP_BACKWARD,
            Media.PLAYBACK_CONTROL_SKIP_FORWARD,
            Media.PLAYBACK_CONTROL_PREVIOUS,
            Media.PLAYBACK_CONTROL_NEXT
        ];
        profile.requirePlaybackNotification = true;
        profile.playbackNotificationThreshold = 30;
        return profile;
    }

    private function moveTo(index as Number) as Content or Null {
        if (index < 0 || index >= mParts.size()) {
            return null;
        }
        mIndex = index;
        mStartOffset = 0;
        return contentAt(index);
    }

    private function contentAt(index as Number) as Content or Null {
        var book = mBook;
        if (book == null || index < 0 || index >= mParts.size()) {
            return null;
        }
        var content = Media.getCachedContentObj(new Media.ContentRef(mParts[index], Media.CONTENT_TYPE_AUDIO));
        // The parts carry no tags of their own: some tags stop playback on real watches.
        var metadata = new Media.ContentMetadata();
        metadata.title = (index + 1) + "/" + book[Store.PART_COUNT] + " " + book[Store.TITLE];
        metadata.artist = book[Store.AUTHOR] as String;
        metadata.album = book[Store.TITLE] as String;
        metadata.trackNumber = index + 1;
        if (index == mIndex && mStartOffset > 0) {
            return new Media.ActiveContent(content.getContentRef(), metadata, mStartOffset);
        }
        content.setMetadata(metadata);
        return content;
    }
}
