import Toybox.Application;
import Toybox.Communications;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Media;
import Toybox.WatchUi;

class BookOrbitApp extends Application.AudioContentProviderApp {

    function initialize() {
        AudioContentProviderApp.initialize();
    }

    function getSyncConfigurationView() as [Views] or [Views, InputDelegates] {
        if (!Api.isConfigured()) {
            return [new MessageView(Rez.Strings.SetupNeeded)];
        }
        return [new MainMenu(), new MainMenuDelegate()];
    }

    function getSyncDelegate() as Communications.SyncDelegate or Null {
        return new BookSyncDelegate();
    }

    function getPlaybackConfigurationView() as [Views] or [Views, InputDelegates] {
        var menu = new PlaybackMenu();
        if (menu.isEmpty()) {
            // Some watches only ever open this view, so it has to lead to the downloads too.
            return getSyncConfigurationView();
        }
        return [menu, new PlaybackMenuDelegate()];
    }

    function getContentDelegate(args as PersistableType) as Media.ContentDelegate {
        return new BookContentDelegate(args instanceof Number ? args : null);
    }

    function getProviderIconInfo() as Media.ProviderIconInfo or Null {
        return new Media.ProviderIconInfo(Rez.Drawables.ProviderIcon, Graphics.COLOR_BLUE);
    }
}
