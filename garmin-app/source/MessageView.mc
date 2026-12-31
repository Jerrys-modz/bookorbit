import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

class MessageView extends WatchUi.View {

    private var mText as String;

    function initialize(text as String or ResourceId) {
        View.initialize();
        mText = text instanceof String ? text : WatchUi.loadResource(text) as String;
    }

    function setText(text as String) as Void {
        mText = text;
        WatchUi.requestUpdate();
    }

    function onUpdate(dc as Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        // The corners of a round screen cut off anything wider.
        var width = dc.getWidth() * 7 / 10;
        var height = dc.getHeight() * 7 / 10;
        new WatchUi.TextArea({
            :text => mText,
            :color => Graphics.COLOR_WHITE,
            :font => [Graphics.FONT_SMALL, Graphics.FONT_TINY, Graphics.FONT_XTINY],
            :justification => Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER,
            :locX => (dc.getWidth() - width) / 2,
            :locY => (dc.getHeight() - height) / 2,
            :width => width,
            :height => height
        }).draw(dc);
    }
}
