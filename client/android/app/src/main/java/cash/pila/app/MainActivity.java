package cash.pila.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import cash.pila.app.nearby.PilaNearbyPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PilaNearbyPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
