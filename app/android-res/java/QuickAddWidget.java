package com.dp1429.ledger;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** Home-screen widget with three one-tap buttons that open the app's quick-add sheet. */
public class QuickAddWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        for (int id : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick);
            views.setOnClickPendingIntent(R.id.w_out, open(context, "out", 101));
            views.setOnClickPendingIntent(R.id.w_in, open(context, "in", 102));
            views.setOnClickPendingIntent(R.id.w_tr, open(context, "transfer", 103));
            manager.updateAppWidget(id, views);
        }
    }

    private static PendingIntent open(Context context, String type, int requestCode) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("ledger://add/" + type), context, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
