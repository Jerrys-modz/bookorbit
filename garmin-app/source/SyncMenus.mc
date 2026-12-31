import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.WatchUi;

class MainMenu extends WatchUi.Menu2 {

    function initialize() {
        Menu2.initialize({ :title => Rez.Strings.AppName });
        addItem(new MenuItem(Rez.Strings.UpNext, null, "up-next", null));
        addItem(new MenuItem(Rez.Strings.Listening, null, "listening", null));
        addItem(new MenuItem(Rez.Strings.Recent, null, "recent", null));
        addItem(new MenuItem(Rez.Strings.OnWatch, null, :onWatch, null));
        addItem(new MenuItem(Rez.Strings.SyncNow, null, :sync, null));
    }
}

class MainMenuDelegate extends WatchUi.Menu2InputDelegate {

    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item as MenuItem) as Void {
        var id = item.getId();
        if (id == :sync) {
            startSync();
        } else if (id == :onWatch) {
            showBooksOnWatch();
        } else {
            WatchUi.pushView(new BookListView(id as String, 0), null, WatchUi.SLIDE_LEFT);
        }
    }

    private function startSync() as Void {
        // Without this the system skips a sync that would only fetch newer positions.
        Storage.setValue(Store.FORCE_KEY, true);
        if (Communications has :startSync2) {
            Communications.startSync2({ :message => WatchUi.loadResource(Rez.Strings.AppName) as String });
        } else {
            Communications.startSync();
        }
    }

    private function showBooksOnWatch() as Void {
        var menu = new BookMenu(Rez.Strings.OnWatch);
        var ids = Store.ids();
        for (var i = 0; i < ids.size(); i++) {
            var book = Store.find(ids[i]);
            if (book != null) {
                menu.addBook(ids[i], book[Store.TITLE] as String, book[Store.AUTHOR] as String);
            }
        }
        if (ids.size() == 0) {
            WatchUi.pushView(new MessageView(Rez.Strings.Empty), null, WatchUi.SLIDE_LEFT);
        } else {
            WatchUi.pushView(menu, new BookMenuDelegate(null, 0), WatchUi.SLIDE_LEFT);
        }
    }
}

//! Books with a switch each. Switching one only records the choice; the sync acts on it.
class BookMenu extends WatchUi.Menu2 {

    function initialize(title as ResourceId) {
        Menu2.initialize({ :title => title });
    }

    function addBook(id as Number, title as String, author as String) as Void {
        var state = { :enabled => WatchUi.loadResource(Rez.Strings.Selected) as String, :disabled => author };
        addItem(new ToggleMenuItem(title, state, [id, title, author], Store.isSelected(id), null));
    }
}

class BookMenuDelegate extends WatchUi.Menu2InputDelegate {

    private var mList as String or Null;
    private var mPage as Number;

    function initialize(list as String or Null, page as Number) {
        Menu2InputDelegate.initialize();
        mList = list;
        mPage = page;
    }

    function onSelect(item as MenuItem) as Void {
        if (item instanceof ToggleMenuItem) {
            var book = item.getId() as Array;
            if (item.isEnabled()) {
                Store.select(book[0] as Number, book[1] as String, book[2] as String);
            } else {
                Store.unselect(book[0] as Number);
            }
        } else if (mList != null) {
            WatchUi.switchToView(new BookListView(mList as String, mPage + 1), null, WatchUi.SLIDE_LEFT);
        }
    }
}

//! Loads one page of a server list, then gives way to its menu.
class BookListView extends MessageView {

    private var mList as String;
    private var mPage as Number;
    private var mRequested as Boolean = false;
    private var mVisible as Boolean = false;

    function initialize(list as String, page as Number) {
        MessageView.initialize(Rez.Strings.Loading);
        mList = list;
        mPage = page;
    }

    function onShow() as Void {
        mVisible = true;
        if (!mRequested) {
            mRequested = true;
            Api.getJson("", { "list" => mList, "page" => mPage }, method(:onBooks));
        }
    }

    function onHide() as Void {
        mVisible = false;
    }

    function onBooks(code as Number, data as Dictionary or String or Null) as Void {
        if (!mVisible) {
            return;
        }
        if (code != 200 || !(data instanceof Dictionary)) {
            setText(Api.errorText(code));
            return;
        }
        var items = data["items"] as Array<Dictionary>;
        if (items.size() == 0) {
            setText(WatchUi.loadResource(Rez.Strings.Empty) as String);
            return;
        }
        var menu = new BookMenu(titleOf(mList));
        for (var i = 0; i < items.size(); i++) {
            menu.addBook(items[i]["id"] as Number, items[i]["title"] as String, items[i]["author"] as String);
        }
        if (data["hasMore"] == true) {
            menu.addItem(new MenuItem(Rez.Strings.More, null, :more, null));
        }
        WatchUi.switchToView(menu, new BookMenuDelegate(mList, mPage), WatchUi.SLIDE_IMMEDIATE);
    }

    private function titleOf(list as String) as ResourceId {
        if (list.equals("up-next")) {
            return Rez.Strings.UpNext;
        }
        return list.equals("listening") ? Rez.Strings.Listening : Rez.Strings.Recent;
    }
}
