import Toybox.Lang;
import Toybox.Media;
import Toybox.WatchUi;

class PlaybackMenu extends WatchUi.Menu2 {

    private var mEmpty as Boolean = true;

    function initialize() {
        Menu2.initialize({ :title => Rez.Strings.AppName });
        var ids = Store.ids();
        for (var i = 0; i < ids.size(); i++) {
            var book = Store.find(ids[i]);
            if (book != null && (book[Store.SAVED] as Number) > 0) {
                addItem(new MenuItem(book[Store.TITLE] as String, describe(book), ids[i], null));
                mEmpty = false;
            }
        }
        addItem(new MenuItem(Rez.Strings.GetBooks, null, :getBooks, null));
    }

    function isEmpty() as Boolean {
        return mEmpty;
    }

    private function describe(book as Store.Book) as String {
        var duration = book[Store.DURATION] as Number;
        var text = (duration > 0 ? (book[Store.POSITION] as Number) * 100 / duration : 0) + "%";
        if ((book[Store.SAVED] as Number) < (book[Store.PART_COUNT] as Number)) {
            text += ", " + book[Store.SAVED] + "/" + book[Store.PART_COUNT] + " " + (WatchUi.loadResource(Rez.Strings.Parts) as String);
        }
        return text;
    }
}

class PlaybackMenuDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as MenuItem) as Void {
        var id = item.getId();
        if (id == :getBooks) {
            WatchUi.pushView(new MainMenu(), new MainMenuDelegate(), WatchUi.SLIDE_LEFT);
        } else {
            Media.startPlayback(id as Number);
        }
    }
}
